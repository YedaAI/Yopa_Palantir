// CLI bridge that drives `logic/recommend_action` for a single
// `OrderException`. Stdout is a JSON document matching the
// `RecommendActionOutput` schema in `@yopa/logic`; stderr carries any human-
// readable error. Exit non-zero on failure.
//
// Usage:
//   pnpm --filter @yopa/app regenerate EX-00001
//
// The Vite dev-server middleware in `vite.config.ts` invokes this script
// over HTTP. Keeping the regenerate logic in a CLI (rather than inlining in
// the middleware) means a developer can also drive it directly without the
// app running, which is the workflow for triaging a model regression.

import { allowNotifyCustomer, allowSplitOrder } from '@yopa/functions';
import { recommendActionOutput, runFlow, SchemaValidationError } from '@yopa/logic';

import { fixture } from '../src/osdk/fixture.gen';

async function main(): Promise<void> {
  const exceptionId = process.argv[2];
  if (!exceptionId) {
    fail('Missing required arg: <exceptionId>. Example: regenerate EX-00001');
  }
  const apiKey = process.env.ANTHROPIC_API_KEY ?? process.env.MODEL_API_KEY;
  if (!apiKey) {
    fail('ANTHROPIC_API_KEY (or MODEL_API_KEY) is not set.');
  }

  const exception = fixture.exceptions.find((e) => e.id === exceptionId);
  if (!exception) {
    fail(`Exception ${exceptionId} not found in fixture.`);
  }
  const unifiedOrder = fixture.unifiedOrders.find((u) => u.id === exception.unified_order_id);
  if (!unifiedOrder) fail(`UnifiedOrder ${exception.unified_order_id} missing from fixture.`);
  const a = fixture.sourceA.find((r) => r.order_id === unifiedOrder.source_a_ref);
  const b = fixture.sourceB.find((r) => r.order_id === unifiedOrder.source_b_ref);
  const customer = fixture.customers.find((c) => c.id === unifiedOrder.customer_id);
  if (!a || !b || !customer) fail('Source/customer rows missing for the unified order.');

  // Build the candidate shape the prompt expects. Same fields the operator
  // app and the eval runner pass in — keeps the prompt input surface uniform.
  const candidate = {
    unified_id: unifiedOrder.id,
    customer_id: unifiedOrder.customer_id,
    external_po: unifiedOrder.external_po,
    source_a_ref: a.order_id,
    source_b_ref: b.order_id,
    a,
    b,
  };

  // Pre-compute policy_results, same shape as evals/runner.ts buildPolicyResults.
  const half = Math.max(1, Math.floor(a.quantity / 2));
  const split = allowSplitOrder({
    current_quantity: a.quantity,
    splits: [{ quantity: half }, { quantity: a.quantity - half }],
  });
  const notify = allowNotifyCustomer({
    region: customer.region,
    now: new Date(exception.opened_at),
  });
  const policy_results = {
    AssignOwner: { allow: true },
    UpdateDueDate: { allow: true },
    SplitOrder: split.allow ? { allow: true } : { allow: false, reason: split.reason },
    EscalateToManager: { allow: true },
    NotifyCustomer: notify.allow ? { allow: true } : { allow: false, reason: notify.reason },
  };

  const workerStub =
    'Workers do not run in the v0.1 local shim — reason directly from the candidate fields below and the policy_results above.';

  try {
    const output = await runFlow({
      flow: 'recommend_action',
      schema: recommendActionOutput,
      apiKey,
      slots: {
        exception,
        candidate,
        customer,
        policy_results,
        worker_order_investigator: workerStub,
        worker_fulfillment_planner: workerStub,
        worker_customer_risk_reviewer: workerStub,
      },
    });
    // Single JSON document on stdout — the Vite middleware streams it back to
    // the browser verbatim.
    process.stdout.write(JSON.stringify(output));
  } catch (e) {
    if (e instanceof SchemaValidationError) {
      fail(`Model output failed schema validation after retry: ${e.details.message}`);
    }
    fail(e instanceof Error ? e.message : String(e));
  }
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

void main();
