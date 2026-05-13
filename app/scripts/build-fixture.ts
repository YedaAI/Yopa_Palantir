// Generates `src/osdk/fixture.gen.ts` from the committed CSVs in
// sample-data/, running the deterministic match + classify
// functions from `functions/` so the app's local OSDK fixture has the same
// shape the live tenant will. Re-run after `pnpm --filter @yopa/sample-data
// generate` if the CSVs change.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { classify, match } from '@yopa/functions';

import type {
  ApprovalTask,
  Citation,
  Customer,
  ExceptionType,
  OrderException,
  OrderStatus,
  RecommendedResolution,
  Region,
  SourceOrderRow,
  Tier,
  UnifiedOrder,
} from '../src/osdk/types';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const SAMPLE = join(ROOT, 'sample-data');
const OUT = join(__dirname, '..', 'src', 'osdk', 'fixture.gen.ts');
const NOW = new Date('2026-05-11T12:00:00Z');

// --- CSV parser ------------------------------------------------------------
// RFC4180-ish parser limited to single-line cells. The generator emits a
// strict CSV (no embedded newlines in any cell) so we don't need a streaming
// parser here.

function parseCsv(text: string): Array<Record<string, string>> {
  const lines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  if (lines.length === 0) return [];
  const headerLine = lines[0];
  if (!headerLine) return [];
  const headers = splitCsvLine(headerLine);
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = cells[i] ?? '';
    });
    return row;
  });
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let buf = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        buf += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        buf += ch ?? '';
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(buf);
      buf = '';
    } else {
      buf += ch ?? '';
    }
  }
  out.push(buf);
  return out;
}

// --- Load + cast -----------------------------------------------------------

const customers: Customer[] = parseCsv(readFileSync(join(SAMPLE, 'customers.csv'), 'utf8')).map(
  (r) => ({
    id: r.id ?? '',
    name: r.name ?? '',
    tier: (r.tier ?? 'standard') as Tier,
    region: (r.region ?? 'NA-East') as Region,
    primary_owner: r.primary_owner ?? '',
    source_a_customer_id: r.source_a_customer_id ?? '',
    source_b_customer_id: r.source_b_customer_id ?? '',
  }),
);

const sourceA: SourceOrderRow[] = parseCsv(
  readFileSync(join(SAMPLE, 'orders_system_a.csv'), 'utf8'),
).map(toOrderRow);
const sourceB: SourceOrderRow[] = parseCsv(
  readFileSync(join(SAMPLE, 'orders_system_b.csv'), 'utf8'),
).map(toOrderRow);

function toOrderRow(r: Record<string, string>): SourceOrderRow {
  return {
    order_id: r.order_id ?? '',
    customer_id: r.customer_id ?? '',
    external_po: r.external_po ?? '',
    status: (r.status ?? 'open') as OrderStatus,
    due_date: r.due_date ?? '',
    owner: r.owner ?? '',
    quantity: Number(r.quantity ?? '0'),
    unit_price: Number(r.unit_price ?? '0'),
  };
}

// --- Reconcile + classify --------------------------------------------------

const customersById = new Map(customers.map((customer) => [customer.id, customer] as const));
const { matched: pairs, unmatched } = match({
  customers,
  ordersA: sourceA,
  ordersB: sourceB,
});

// --- Build ontology rows ---------------------------------------------------

const unifiedOrders: UnifiedOrder[] = [];
const exceptions: OrderException[] = [];
const recommendations: RecommendedResolution[] = [];

let exceptionCounter = 0;
let resolutionCounter = 0;

for (const pair of pairs) {
  const customer = customersById.get(pair.customer_id);
  if (!customer) {
    throw new Error(`Missing customer ${pair.customer_id} for matched order ${pair.unified_id}.`);
  }

  const { a, b } = pair;
  const exceptionType = classify(pair, { now: NOW });
  // Use the A-side values as the "current reconciled" state on UnifiedOrder.
  // The actual reconciliation picks the prior consensus; for fixture purposes
  // A wins consistently which is good enough.
  const unifiedId = pair.unified_id;
  unifiedOrders.push({
    id: unifiedId,
    customer_id: customer.id,
    external_po: pair.external_po,
    status: a.status,
    due_date: a.due_date,
    owner: a.owner,
    quantity: a.quantity,
    unit_price: a.unit_price,
    source_a_ref: pair.source_a_ref,
    source_b_ref: pair.source_b_ref,
  });

  if (!exceptionType) continue;
  exceptionCounter++;
  const exceptionId = `EX-${String(exceptionCounter).padStart(5, '0')}`;
  const severity: 'low' | 'medium' | 'high' =
    customer.tier === 'platinum' ? 'high' : customer.tier === 'gold' ? 'medium' : 'low';
  exceptions.push({
    id: exceptionId,
    unified_order_id: unifiedId,
    exception_type: exceptionType,
    severity,
    opened_at: '2026-05-09T08:30:00Z',
    state: 'open',
  });

  const recs = ruleBasedRecommendations(exceptionId, exceptionType, customer, a, b);
  for (const r of recs) {
    resolutionCounter++;
    r.id = `RR-${String(resolutionCounter).padStart(5, '0')}`;
    recommendations.push(r);
  }
}

function ruleBasedRecommendations(
  exceptionId: string,
  type: ExceptionType,
  customer: Customer,
  a: SourceOrderRow,
  b: SourceOrderRow,
): RecommendedResolution[] {
  // Hand-rolled stand-in for `logic/recommend_action`. Produces 1–2 plausible
  // recommendations per exception type with grounded citations. Replaced
  // wholesale once the model-driven flow runs against a real tenant.
  const unifiedOrderId = `UO::${customer.id}::${a.external_po}`;
  const citeBoth = (field: string): Citation[] => [
    { source: 'a', ref: a.order_id, field },
    { source: 'b', ref: b.order_id, field },
  ];

  switch (type) {
    case 'status_conflict':
      return [
        baseRec({
          exception_id: exceptionId,
          action_type: 'AssignOwner',
          payload: { unified_order_id: unifiedOrderId, new_owner: customer.primary_owner },
          rationale: `Source A reports status=${a.status}; source B reports status=${b.status}. Route to the customer's primary owner to reconcile.`,
          citations: citeBoth('status'),
          risk_notes: 'Status mismatch may indicate a missed shipment confirmation in one system.',
          score: 0.78,
        }),
        baseRec({
          exception_id: exceptionId,
          action_type: 'EscalateToManager',
          payload: { exception_id: exceptionId, justification: 'Cross-system status mismatch on customer-tier ' + customer.tier + ' account.' },
          rationale: 'Persistent status disagreement; manager review recommended.',
          citations: citeBoth('status'),
          risk_notes: '',
          score: 0.42,
        }),
      ];
    case 'due_date_risk':
      return [
        baseRec({
          exception_id: exceptionId,
          action_type: 'UpdateDueDate',
          payload: { unified_order_id: unifiedOrderId, new_due_date: '2026-06-15', reason: 'past_due_correction' },
          rationale: `Source A due_date=${a.due_date} is in the past; correcting to a near-term recovery window.`,
          citations: [{ source: 'a', ref: a.order_id, field: 'due_date' }],
          risk_notes: customer.tier === 'platinum' ? 'Platinum tier — notify the customer in the same approval batch.' : '',
          score: 0.85,
        }),
        baseRec({
          exception_id: exceptionId,
          action_type: 'NotifyCustomer',
          payload: { customer_id: customer.id, channel: 'email', template_id: 'due_date_shift', variables: { order_id: a.order_id } },
          rationale: 'Inform the customer about the due-date correction in their local business hours.',
          citations: [
            { source: 'a', ref: a.order_id, field: 'due_date' },
            { source: 'customer', ref: customer.id, field: 'region' },
          ],
          risk_notes: 'Subject to NotifyCustomer business-hours policy.',
          score: 0.64,
        }),
      ];
    case 'owner_mismatch':
      return [
        baseRec({
          exception_id: exceptionId,
          action_type: 'AssignOwner',
          payload: { unified_order_id: unifiedOrderId, new_owner: a.owner },
          rationale: `Source A owner=${a.owner} vs source B owner=${b.owner}. Adopt source A's owner as the canonical assignment.`,
          citations: citeBoth('owner'),
          risk_notes: '',
          score: 0.71,
        }),
      ];
    case 'quantity_drift': {
      const delta = Math.abs(a.quantity - b.quantity);
      return [
        baseRec({
          exception_id: exceptionId,
          action_type: a.quantity >= 10 ? 'SplitOrder' : 'EscalateToManager',
          payload:
            a.quantity >= 10
              ? {
                  unified_order_id: unifiedOrderId,
                  splits: [
                    { quantity: Math.min(a.quantity, b.quantity), due_date: a.due_date, owner: a.owner },
                    { quantity: delta, due_date: a.due_date, owner: a.owner },
                  ],
                }
              : { exception_id: exceptionId, justification: 'Quantity drift below split-order floor.' },
          rationale:
            a.quantity >= 10
              ? `Split into a confirmed portion (${Math.min(a.quantity, b.quantity)}) and a disputed portion (${delta}).`
              : 'Quantity drift on a sub-floor order; manager call.',
          citations: citeBoth('quantity'),
          risk_notes: 'SplitOrder requires quantity >= 10 per the v0.1 policy.',
          score: a.quantity >= 10 ? 0.82 : 0.55,
          policy_blocked: a.quantity < 10,
        }),
      ];
    }
  }
}

function baseRec(
  input: Omit<RecommendedResolution, 'id' | 'missing_evidence' | 'policy_blocked'> & {
    policy_blocked?: boolean;
  },
): RecommendedResolution {
  return {
    id: '',
    exception_id: input.exception_id,
    action_type: input.action_type,
    payload: input.payload,
    rationale: input.rationale,
    citations: input.citations,
    risk_notes: input.risk_notes,
    score: input.score,
    policy_blocked: input.policy_blocked ?? false,
    missing_evidence: false,
  };
}

// Seed a handful of pre-existing approval tasks so the audit trail is not
// empty on first load. Mix of approved + rejected to exercise both states.
const approvalTasks: ApprovalTask[] = [];
const firstThreeExceptions = exceptions.slice(0, 3);
firstThreeExceptions.forEach((ex, idx) => {
  const rec = recommendations.find((r) => r.exception_id === ex.id);
  if (!rec) return;
  // Conditional spread keeps `exactOptionalPropertyTypes` happy — setting a
  // declared-optional field to `undefined` is rejected by the typechecker.
  approvalTasks.push({
    id: `AT-${String(idx + 1).padStart(5, '0')}`,
    resolution_id: rec.id,
    reviewer: idx === 1 ? 'samuel.chen' : 'priya.patel',
    decision: idx === 2 ? 'rejected' : 'approved',
    decided_at: `2026-05-1${idx}T14:${10 + idx * 5}:00Z`,
    ...(idx === 2 ? { comment: 'Need to verify supplier confirmation before reassigning.' } : {}),
    ...(idx !== 2 ? { applied_action_id: `ACT-${String(idx + 1).padStart(5, '0')}` } : {}),
  });
});

// --- Emit ------------------------------------------------------------------

const banner = `// AUTO-GENERATED by app/scripts/build-fixture.ts. Do not edit by hand —
// rerun the script after sample-data CSVs change.`;

const fixture = {
  customers,
  unifiedOrders,
  sourceA,
  sourceB,
  exceptions,
  recommendations,
  approvalTasks,
};

writeFileSync(
  OUT,
  `${banner}

import type { FixtureBundle } from './types';

export const fixture: FixtureBundle = ${JSON.stringify(fixture, null, 2)};
`,
);

console.log(
  `Wrote ${OUT.replace(ROOT + '/', '')}: ${customers.length} customers, ${unifiedOrders.length} unified orders, ${exceptions.length} exceptions, ${recommendations.length} recommendations, ${approvalTasks.length} approval tasks, ${unmatched.length} unmatched source rows.`,
);
