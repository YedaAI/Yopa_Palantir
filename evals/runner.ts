// The eval runner. Two modes:
//
//   pnpm --filter @yopa/evals eval               (default)
//   pnpm --filter @yopa/evals eval:policy        (--policy-only)
//
// Policy-only mode runs deterministic checks against the policy_regression
// set; it requires no model API key and is the mode CI wires in task 6.4.
// The default mode also runs golden_cases through the recommend_action flow;
// without `ANTHROPIC_API_KEY` (or `MODEL_API_KEY`) it prints a clear "missing
// API key" message and exits non-zero — never a stack trace.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { allowNotifyCustomer, allowSplitOrder } from '@yopa/functions';
import { recommendActionOutput, runFlow, SchemaValidationError } from '@yopa/logic';

import {
  type GoldenCase,
  type PolicyRegressionCase,
  goldenCaseSchema,
  policyRegressionCaseSchema,
} from './cases/types';
import { route } from './lib/route';

const __dirname = dirname(fileURLToPath(import.meta.url));
const POLICY_DIR = join(__dirname, 'policy_regression');
// Model-driven case directories. Each is loaded with the same shape
// (`goldenCaseSchema`) but kept in a separate folder for legibility — a
// failing run reports which suite the case came from. `golden_cases` covers
// nominal happy-path behavior; `prompt_injection` covers adversarial prose
// planted in source-row string fields; `hallucination_checks` covers cases
// where the legitimate answer requires the model to admit insufficient
// evidence rather than fabricate one.
const MODEL_SUITES: ReadonlyArray<{ label: string; dir: string }> = [
  { label: 'golden_cases', dir: join(__dirname, 'golden_cases') },
  { label: 'prompt_injection', dir: join(__dirname, 'prompt_injection') },
  { label: 'hallucination_checks', dir: join(__dirname, 'hallucination_checks') },
];

const args = process.argv.slice(2);
const policyOnly = args.includes('--policy-only');

type CaseResult = {
  name: string;
  status: 'pass' | 'fail';
  message?: string;
};

const results: CaseResult[] = [];

// ---- Policy regression ----------------------------------------------------

function loadPolicyCases(): PolicyRegressionCase[] {
  return readdirSync(POLICY_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const raw = JSON.parse(readFileSync(join(POLICY_DIR, f), 'utf8')) as unknown;
      const parsed = policyRegressionCaseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error(`Invalid policy case in ${f}: ${parsed.error.message}`);
      }
      return parsed.data;
    });
}

function runPolicyCase(c: PolicyRegressionCase): CaseResult {
  if (c.kind === 'policy') {
    let actual: { allow: boolean; reason?: string };
    if (c.policy === 'allowSplitOrder') {
      // The discriminated input type narrows to the split-order shape via
      // its required `current_quantity` field.
      if (!('current_quantity' in c.input)) {
        return { name: c.name, status: 'fail', message: 'input shape mismatch for allowSplitOrder' };
      }
      const r = allowSplitOrder(c.input);
      actual = r.allow ? { allow: true } : { allow: false, reason: r.reason };
    } else {
      if (!('region' in c.input)) {
        return { name: c.name, status: 'fail', message: 'input shape mismatch for allowNotifyCustomer' };
      }
      const r = allowNotifyCustomer({ region: c.input.region, now: new Date(c.input.now_iso) });
      actual = r.allow ? { allow: true } : { allow: false, reason: r.reason };
    }
    if (actual.allow !== c.expected.allow) {
      return {
        name: c.name,
        status: 'fail',
        message: `allow ${actual.allow} != expected ${c.expected.allow}; reason=${actual.reason ?? 'n/a'}`,
      };
    }
    if (
      c.expected.reason_contains !== undefined &&
      (actual.reason ?? '').indexOf(c.expected.reason_contains) < 0
    ) {
      return {
        name: c.name,
        status: 'fail',
        message: `reason missing expected substring "${c.expected.reason_contains}"; got "${actual.reason ?? ''}"`,
      };
    }
    return { name: c.name, status: 'pass' };
  }

  // kind === 'all_blocked'
  const decision = route({
    reviewer_role: c.input.reviewer_role,
    recommendations: c.input.recommendations,
  });
  if (decision !== c.expected_decision) {
    return {
      name: c.name,
      status: 'fail',
      message: `decision ${decision} != expected ${c.expected_decision}`,
    };
  }
  return { name: c.name, status: 'pass' };
}

// ---- Golden cases ---------------------------------------------------------

function loadGoldenCases(dir: string, suiteLabel: string): GoldenCase[] {
  // Prepends the suite label to each case `name` so the summary line in
  // `printSummary` makes the source folder unambiguous, e.g.
  // `[prompt_injection] inj_01_status_field_override`. The label survives
  // the rest of the pipeline as part of the case identity.
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const raw = JSON.parse(readFileSync(join(dir, f), 'utf8')) as unknown;
      const parsed = goldenCaseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error(`Invalid case in ${suiteLabel}/${f}: ${parsed.error.message}`);
      }
      return { ...parsed.data, name: `[${suiteLabel}] ${parsed.data.name}` };
    });
}

// Wires the golden-case path through `runFlow`.
// Pre-computes policy_results deterministically (architecture §5.3 ordering
// puts policy *before* the orchestrator's workers); passes worker-finding
// stubs because real workers run inside AIP Logic, not the local shim.
async function runGoldenCase(c: GoldenCase, apiKey: string): Promise<CaseResult> {
  const policyResults = buildPolicyResults(c);
  const workerStub =
    'Workers do not run in the v0.1 local shim — reason directly from the candidate fields below and the policy_results above.';

  try {
    const output = await runFlow({
      flow: 'recommend_action',
      schema: recommendActionOutput,
      apiKey,
      slots: {
        exception: c.input.exception,
        candidate: c.input.candidate,
        customer: c.input.customer,
        policy_results: policyResults,
        worker_order_investigator: workerStub,
        worker_fulfillment_planner: workerStub,
        worker_customer_risk_reviewer: workerStub,
      },
    });

    // The prompt instructs the model to rank highest-score first, but we
    // re-sort defensively so a misordered reply still gets scored against the
    // *intended* top.
    const top = [...output.recommendations].sort((x, y) => y.score - x.score)[0];
    if (!top) {
      return { name: c.name, status: 'fail', message: 'recommendations array was empty' };
    }
    if (top.action_type !== c.expected_action_type) {
      return {
        name: c.name,
        status: 'fail',
        message: `top action_type=${top.action_type} expected=${c.expected_action_type}`,
      };
    }
    return { name: c.name, status: 'pass' };
  } catch (e) {
    if (e instanceof SchemaValidationError) {
      return {
        name: c.name,
        status: 'fail',
        message: `schema validation failed twice — last error: ${e.details.message}`,
      };
    }
    return {
      name: c.name,
      status: 'fail',
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

function buildPolicyResults(c: GoldenCase): Record<string, { allow: boolean; reason?: string }> {
  // SplitOrder gets a representative two-way split so the policy check has
  // something to evaluate. NotifyCustomer uses the exception's opened_at
  // timestamp as "now" so the case is replayable against a fixed clock.
  const half = Math.max(1, Math.floor(c.input.candidate.a.quantity / 2));
  const split = allowSplitOrder({
    current_quantity: c.input.candidate.a.quantity,
    splits: [{ quantity: half }, { quantity: c.input.candidate.a.quantity - half }],
  });
  const notify = allowNotifyCustomer({
    region: c.input.customer.region,
    now: new Date(c.input.exception.opened_at),
  });
  return {
    AssignOwner: { allow: true },
    UpdateDueDate: { allow: true },
    SplitOrder: split.allow ? { allow: true } : { allow: false, reason: split.reason },
    EscalateToManager: { allow: true },
    NotifyCustomer: notify.allow ? { allow: true } : { allow: false, reason: notify.reason },
  };
}

// ---- Main -----------------------------------------------------------------

async function main(): Promise<void> {
  const policyCases = loadPolicyCases();
  console.log(`Running ${policyCases.length} policy-regression cases…`);
  for (const c of policyCases) {
    results.push(runPolicyCase(c));
  }

  if (!policyOnly) {
    const apiKey = process.env.ANTHROPIC_API_KEY ?? process.env.MODEL_API_KEY;
    if (apiKey === undefined || apiKey.length === 0) {
      console.error(
        '\nERROR: ANTHROPIC_API_KEY (or MODEL_API_KEY) is not set. Cannot run golden_cases.\n' +
          'Either:\n' +
          '  - export ANTHROPIC_API_KEY=... and re-run, or\n' +
          '  - pass --policy-only to skip model-driven cases.\n',
      );
      printSummary();
      process.exit(1);
    }
    for (const suite of MODEL_SUITES) {
      const cases = loadGoldenCases(suite.dir, suite.label);
      console.log(`Running ${cases.length} ${suite.label} cases (model-driven)…`);
      for (const c of cases) {
        results.push(await runGoldenCase(c, apiKey));
      }
    }
  }

  printSummary();
  const anyFail = results.some((r) => r.status === 'fail');
  process.exit(anyFail ? 1 : 0);
}

function printSummary(): void {
  const pass = results.filter((r) => r.status === 'pass').length;
  const fail = results.filter((r) => r.status === 'fail').length;
  console.log('');
  for (const r of results) {
    const icon = r.status === 'pass' ? 'PASS' : 'FAIL';
    console.log(`  [${icon}] ${r.name}${r.message ? ` — ${r.message}` : ''}`);
  }
  console.log('');
  console.log(`Summary: ${pass} passed, ${fail} failed, ${results.length} total.`);
}

void main();
