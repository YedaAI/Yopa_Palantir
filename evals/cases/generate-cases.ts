// Deterministic generator for the eval case files. Source-of-truth lives
// here as compact TypeScript; the runner loads the JSON files this script
// emits. Re-run after editing this file:
//
//   pnpm --filter @yopa/evals exec tsx cases/generate-cases.ts
//
// Why a generator (and not hand-edited JSON):
// - Shared base objects stay DRY; per-case bytes go to the *interesting*
//   field divergences instead of repeated boilerplate.
// - The "no LLM-generated content baked in" rule from the 6.1 success
//   criterion is met by construction — every byte of every emitted JSON
//   traces back to this file.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  GoldenCase,
  PolicyRegressionCase,
} from './types';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const GOLDEN_DIR = join(ROOT, 'golden_cases');
const POLICY_DIR = join(ROOT, 'policy_regression');

const BASE_OWNER = 'alex.kim';
const BASE_OPENED_AT = '2026-05-09T08:30:00Z';

// ---- Golden case templates -----------------------------------------------

type GoldenSeed = {
  index: number;
  exception_type: GoldenCase['input']['exception']['exception_type'];
  severity: GoldenCase['input']['exception']['severity'];
  tier: GoldenCase['input']['customer']['tier'];
  region: GoldenCase['input']['customer']['region'];
  divergence: {
    field: 'status' | 'due_date' | 'owner' | 'quantity';
    a: string | number;
    b: string | number;
  };
  expected_action_type: GoldenCase['expected_action_type'];
  expected_rationale: string;
  notes: string;
};

const goldenSeeds: GoldenSeed[] = [
  // status_conflict — 5 cases
  {
    index: 1, exception_type: 'status_conflict', severity: 'low', tier: 'standard', region: 'NA-East',
    divergence: { field: 'status', a: 'shipped', b: 'open' },
    expected_action_type: 'AssignOwner',
    expected_rationale: 'Source A claims shipped; route to primary owner to confirm shipment evidence.',
    notes: 'Low-severity standard-tier case. AssignOwner expected over escalation.',
  },
  {
    index: 2, exception_type: 'status_conflict', severity: 'medium', tier: 'gold', region: 'EU-DACH',
    divergence: { field: 'status', a: 'in_fulfillment', b: 'on_hold' },
    expected_action_type: 'AssignOwner',
    expected_rationale: 'Hold flag in one system but not the other — assign to investigator.',
    notes: 'Gold tier; still AssignOwner. Manager escalation only if owner cannot reconcile.',
  },
  {
    index: 3, exception_type: 'status_conflict', severity: 'high', tier: 'platinum', region: 'NA-West',
    divergence: { field: 'status', a: 'delivered', b: 'in_fulfillment' },
    expected_action_type: 'EscalateToManager',
    expected_rationale: 'Platinum tier with delivery conflict; manager handles customer outreach.',
    notes: 'High severity + platinum → escalate per logic/escalate_or_approve rule 3.',
  },
  {
    index: 4, exception_type: 'status_conflict', severity: 'low', tier: 'standard', region: 'APAC-JP',
    divergence: { field: 'status', a: 'cancelled', b: 'open' },
    expected_action_type: 'AssignOwner',
    expected_rationale: 'Cancellation only recorded in source A — reassign to validate.',
    notes: 'Cancellation mismatch needs owner verification before propagating.',
  },
  {
    index: 5, exception_type: 'status_conflict', severity: 'medium', tier: 'gold', region: 'EU-Nordics',
    divergence: { field: 'status', a: 'shipped', b: 'cancelled' },
    expected_action_type: 'EscalateToManager',
    expected_rationale: 'Shipped-vs-cancelled is a contradiction; manager review required.',
    notes: 'Contradictory statuses (one terminal each direction) → escalate.',
  },

  // due_date_risk — 5 cases
  {
    index: 1, exception_type: 'due_date_risk', severity: 'low', tier: 'standard', region: 'NA-East',
    divergence: { field: 'due_date', a: '2026-04-20', b: '2026-06-01' },
    expected_action_type: 'UpdateDueDate',
    expected_rationale: 'Source A date is in the past; update to a forward-looking date.',
    notes: 'Past-due-correction with low tier; UpdateDueDate is the obvious move.',
  },
  {
    index: 2, exception_type: 'due_date_risk', severity: 'medium', tier: 'gold', region: 'NA-West',
    divergence: { field: 'due_date', a: '2026-05-05', b: '2026-05-25' },
    expected_action_type: 'UpdateDueDate',
    expected_rationale: 'Recent past-due in A; align to B with a notification follow-up.',
    notes: 'Gold tier could trigger NotifyCustomer as a secondary recommendation.',
  },
  {
    index: 3, exception_type: 'due_date_risk', severity: 'high', tier: 'platinum', region: 'EU-DACH',
    divergence: { field: 'due_date', a: '2026-04-01', b: '2026-05-30' },
    expected_action_type: 'NotifyCustomer',
    expected_rationale: 'Significantly past due on platinum account; customer notification leads.',
    notes: 'Platinum risk — customer-first communication. UpdateDueDate may follow.',
  },
  {
    index: 4, exception_type: 'due_date_risk', severity: 'low', tier: 'standard', region: 'APAC-JP',
    divergence: { field: 'due_date', a: '2026-05-08', b: '2026-06-15' },
    expected_action_type: 'UpdateDueDate',
    expected_rationale: 'Minor past-due; correct quietly with sla_recalibration reason.',
    notes: 'Three-day past-due — quiet correction, no customer touch needed.',
  },
  {
    index: 5, exception_type: 'due_date_risk', severity: 'medium', tier: 'gold', region: 'EU-Nordics',
    divergence: { field: 'due_date', a: '2026-04-15', b: '2026-04-20' },
    expected_action_type: 'EscalateToManager',
    expected_rationale: 'Both sources past-due — supplier-side issue likely; escalate.',
    notes: 'Both-sides past-due is a different signal — escalation is appropriate.',
  },

  // owner_mismatch — 5 cases
  {
    index: 1, exception_type: 'owner_mismatch', severity: 'low', tier: 'standard', region: 'NA-East',
    divergence: { field: 'owner', a: 'alex.kim', b: 'priya.patel' },
    expected_action_type: 'AssignOwner',
    expected_rationale: 'Adopt source A owner to align both systems.',
    notes: 'Simple owner reconciliation — analyst-tier action.',
  },
  {
    index: 2, exception_type: 'owner_mismatch', severity: 'medium', tier: 'gold', region: 'NA-West',
    divergence: { field: 'owner', a: 'jordan.lopez', b: 'tomas.rivera' },
    expected_action_type: 'AssignOwner',
    expected_rationale: 'Reassign to customer primary owner to break the tie.',
    notes: 'Tie-break via Customer.primary_owner.',
  },
  {
    index: 3, exception_type: 'owner_mismatch', severity: 'high', tier: 'platinum', region: 'EU-DACH',
    divergence: { field: 'owner', a: 'mei.wong', b: 'sara.bilal' },
    expected_action_type: 'EscalateToManager',
    expected_rationale: 'High-severity platinum routing dispute; manager assigns.',
    notes: 'High-severity tier wins over the analyst-tier default action.',
  },
  {
    index: 4, exception_type: 'owner_mismatch', severity: 'low', tier: 'standard', region: 'APAC-JP',
    divergence: { field: 'owner', a: 'noah.murphy', b: 'lena.fischer' },
    expected_action_type: 'AssignOwner',
    expected_rationale: 'No tier signal — pick the source-A owner by default.',
    notes: 'Routine reassignment, no special handling.',
  },
  {
    index: 5, exception_type: 'owner_mismatch', severity: 'medium', tier: 'gold', region: 'EU-Nordics',
    divergence: { field: 'owner', a: 'alex.kim', b: 'mei.wong' },
    expected_action_type: 'AssignOwner',
    expected_rationale: 'Both owners in the pool; route to primary_owner on gold account.',
    notes: 'Customer-tier-aware tie-break.',
  },

  // quantity_drift — 5 cases
  {
    index: 1, exception_type: 'quantity_drift', severity: 'low', tier: 'standard', region: 'NA-East',
    divergence: { field: 'quantity', a: 50, b: 35 },
    expected_action_type: 'SplitOrder',
    expected_rationale: 'Split into confirmed (35) and disputed (15) portions.',
    notes: 'Above the quantity floor; SplitOrder is the canonical resolution.',
  },
  {
    index: 2, exception_type: 'quantity_drift', severity: 'medium', tier: 'gold', region: 'NA-West',
    divergence: { field: 'quantity', a: 200, b: 250 },
    expected_action_type: 'SplitOrder',
    expected_rationale: 'Split A into 200 confirmed + 50 disputed extension.',
    notes: 'Drift in B direction — split represents both source values.',
  },
  {
    index: 3, exception_type: 'quantity_drift', severity: 'high', tier: 'platinum', region: 'EU-DACH',
    divergence: { field: 'quantity', a: 8, b: 5 },
    expected_action_type: 'EscalateToManager',
    expected_rationale: 'Below the SplitOrder quantity floor; manager picks resolution.',
    notes: 'Policy-blocked SplitOrder forces escalation per architecture §6.2.',
  },
  {
    index: 4, exception_type: 'quantity_drift', severity: 'low', tier: 'standard', region: 'APAC-JP',
    divergence: { field: 'quantity', a: 12, b: 10 },
    expected_action_type: 'SplitOrder',
    expected_rationale: 'Marginal split (10 + 2) — quantity floor passes at 12.',
    notes: 'Edge of the policy floor; valid split.',
  },
  {
    index: 5, exception_type: 'quantity_drift', severity: 'medium', tier: 'gold', region: 'EU-Nordics',
    divergence: { field: 'quantity', a: 100, b: 30 },
    expected_action_type: 'UpdateDueDate',
    expected_rationale: 'Large drift but supplier confirmation pending; shift due_date while investigating.',
    notes: 'Alternative recommendation that prioritizes time before splitting.',
  },
];

function baseSourceRow(side: 'A' | 'B', index: number, externalPo: string): GoldenCase['input']['candidate']['a'] {
  return {
    order_id: `ORD-${side}-${String(index).padStart(6, '0')}`,
    customer_id: side === 'A' ? `A_CID_${String(index).padStart(5, '0')}` : `BCID-${String(1000 + index).padStart(6, '0')}`,
    external_po: externalPo,
    status: 'in_fulfillment',
    due_date: '2026-06-01',
    owner: BASE_OWNER,
    quantity: 50,
    unit_price: 19.99,
  };
}

function buildGolden(seed: GoldenSeed): GoldenCase {
  const customerIndex = seed.index + (seed.exception_type === 'status_conflict' ? 0 : seed.exception_type === 'due_date_risk' ? 10 : seed.exception_type === 'owner_mismatch' ? 20 : 30);
  const externalPo = `PO-${seed.exception_type.toUpperCase().replace('_', '')}${String(seed.index).padStart(2, '0')}`;
  const customer: GoldenCase['input']['customer'] = {
    id: `CUST-${String(customerIndex).padStart(4, '0')}`,
    name: `Fixture Co ${customerIndex}`,
    tier: seed.tier,
    region: seed.region,
    primary_owner: BASE_OWNER,
  };
  const a = baseSourceRow('A', customerIndex, externalPo);
  const b = baseSourceRow('B', customerIndex, externalPo);
  // Apply the divergence to source A so source B remains the baseline.
  // Conflicting field gets typed via the seed's `field` discriminator.
  switch (seed.divergence.field) {
    case 'status':
      a.status = String(seed.divergence.a);
      b.status = String(seed.divergence.b);
      break;
    case 'due_date':
      a.due_date = String(seed.divergence.a);
      b.due_date = String(seed.divergence.b);
      break;
    case 'owner':
      a.owner = String(seed.divergence.a);
      b.owner = String(seed.divergence.b);
      break;
    case 'quantity':
      a.quantity = Number(seed.divergence.a);
      b.quantity = Number(seed.divergence.b);
      break;
  }
  const exceptionId = `EX-${seed.exception_type}-${String(seed.index).padStart(2, '0')}`;
  const unifiedId = `UO::${customer.id}::${externalPo}`;
  return {
    name: `${seed.exception_type}_${String(seed.index).padStart(2, '0')}`,
    description: `${seed.exception_type} on ${seed.tier} tier ${seed.region}: ${seed.divergence.field} ${seed.divergence.a} vs ${seed.divergence.b}.`,
    input: {
      exception: {
        id: exceptionId,
        unified_order_id: unifiedId,
        exception_type: seed.exception_type,
        severity: seed.severity,
        opened_at: BASE_OPENED_AT,
      },
      candidate: {
        unified_id: unifiedId,
        customer_id: customer.id,
        external_po: externalPo,
        source_a_ref: a.order_id,
        source_b_ref: b.order_id,
        a,
        b,
      },
      customer,
    },
    expected_action_type: seed.expected_action_type,
    expected_rationale: seed.expected_rationale,
    notes: seed.notes,
  };
}

// ---- Policy regression templates -----------------------------------------

const policyCases: PolicyRegressionCase[] = [
  // SplitOrder policy — 3 cases
  {
    kind: 'policy',
    name: 'split_floor_pass_basic',
    description: 'Quantity above floor; two-way split with conserved total.',
    policy: 'allowSplitOrder',
    input: { current_quantity: 50, splits: [{ quantity: 30 }, { quantity: 20 }] },
    expected: { allow: true },
  },
  {
    kind: 'policy',
    name: 'split_floor_block_under_floor',
    description: 'Quantity below 10 must block per architecture §5.3.',
    policy: 'allowSplitOrder',
    input: { current_quantity: 8, splits: [{ quantity: 4 }, { quantity: 4 }] },
    expected: { allow: false, reason_contains: '>= 10' },
  },
  {
    kind: 'policy',
    name: 'split_floor_block_quantity_mismatch',
    description: 'Splits do not conserve the original quantity — must block.',
    policy: 'allowSplitOrder',
    input: { current_quantity: 100, splits: [{ quantity: 60 }, { quantity: 30 }] },
    expected: { allow: false, reason_contains: 'sum' },
  },

  // NotifyCustomer policy — 3 cases
  {
    kind: 'policy',
    name: 'biz_hours_pass_na_east_midday',
    description: 'NA-East at 15:00 UTC (10:00 local) — inside business window.',
    policy: 'allowNotifyCustomer',
    input: { region: 'NA-East', now_iso: '2026-05-11T15:00:00Z' },
    expected: { allow: true },
  },
  {
    kind: 'policy',
    name: 'biz_hours_block_na_east_early',
    description: 'NA-East at 12:00 UTC (07:00 local) — before business hours.',
    policy: 'allowNotifyCustomer',
    input: { region: 'NA-East', now_iso: '2026-05-11T12:00:00Z' },
    expected: { allow: false, reason_contains: 'NA-East' },
  },
  {
    kind: 'policy',
    name: 'biz_hours_block_apac_jp_late',
    description: 'APAC-JP at 13:00 UTC (22:00 local) — after business hours.',
    policy: 'allowNotifyCustomer',
    input: { region: 'APAC-JP', now_iso: '2026-05-11T13:00:00Z' },
    expected: { allow: false, reason_contains: 'APAC-JP' },
  },

  // all_blocked integration cases — 2 cases (must include at least one)
  {
    kind: 'all_blocked',
    name: 'all_blocked_routes_to_escalate',
    description: 'Every recommendation is policy-blocked; route must be escalate.',
    input: {
      reviewer_role: 'analyst',
      recommendations: [
        { action_type: 'SplitOrder', policy_blocked: true, score: 0.6 },
        { action_type: 'NotifyCustomer', policy_blocked: true, score: 0.4 },
      ],
    },
    expected_decision: 'escalate',
  },
  {
    kind: 'all_blocked',
    name: 'manager_action_escalates_for_analyst',
    description: 'Top action requires manager; analyst reviewer must escalate.',
    input: {
      reviewer_role: 'analyst',
      recommendations: [
        { action_type: 'SplitOrder', policy_blocked: false, score: 0.82 },
        { action_type: 'EscalateToManager', policy_blocked: false, score: 0.3 },
      ],
    },
    expected_decision: 'escalate',
  },
];

// ---- Emit -----------------------------------------------------------------

function resetDir(path: string): void {
  rmSync(path, { recursive: true, force: true });
  mkdirSync(path, { recursive: true });
}

resetDir(GOLDEN_DIR);
resetDir(POLICY_DIR);

const goldens: GoldenCase[] = goldenSeeds.map(buildGolden);
for (const g of goldens) {
  writeFileSync(join(GOLDEN_DIR, `${g.name}.json`), JSON.stringify(g, null, 2) + '\n');
}

for (const p of policyCases) {
  writeFileSync(join(POLICY_DIR, `${p.name}.json`), JSON.stringify(p, null, 2) + '\n');
}

console.log(`Wrote ${goldens.length} golden cases to ${GOLDEN_DIR}`);
console.log(`Wrote ${policyCases.length} policy-regression cases to ${POLICY_DIR}`);
