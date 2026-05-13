// Synthetic CSV generator.
//
// Why this script exists, not just three checked-in CSVs:
// - The architecture (docs/architecture.md §4.1) needs ontology-shaped data
//   with deliberate cross-source conflicts so the reconciliation layer and
//   recommendation flow have something to chew on.
// - Reproducibility is a requirement: identical reruns must produce
//   byte-identical CSVs so the eval harness (Phase 6) is stable.
// - PII-free is a requirement: Faker with a fixed seed gives plausible names
//   and IDs without leaking anything real.
//
// Layout invariants this script enforces:
// - Every order has a row in both source A and source B. Conflicts emerge
//   from field-level divergence, not from rows that exist in only one system.
// - Customer crosswalk lives on the Customer record (docs/architecture.md
//   §4.1 — `Customer.crosswalk_ids`). Each order in A/B carries that source's
//   local customer id; the Customer object is what unifies them.
// - At least 5 rows per `exception_type` (status_conflict, due_date_risk,
//   owner_mismatch, quantity_drift). We seed 8 of each for safety margin.

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { faker } from '@faker-js/faker';

// "Today" anchor for due-date math. Matches the system date at the time the
// generator was authored; do not bind to `Date.now()` or reruns lose
// reproducibility.
const TODAY = new Date('2026-05-11T00:00:00Z');
const SEED = 20260511;

// Small fixed owner pool so collisions and conflicts are plausible rather than
// always landing on a brand-new name.
const OWNERS = [
  'alex.kim',
  'priya.patel',
  'jordan.lopez',
  'tomas.rivera',
  'mei.wong',
  'sara.bilal',
  'noah.murphy',
  'lena.fischer',
] as const;

const STATUSES = [
  'open',
  'in_fulfillment',
  'shipped',
  'delivered',
  'on_hold',
  'cancelled',
] as const;

type Tier = 'standard' | 'gold' | 'platinum';

const REGIONS = ['NA-East', 'NA-West', 'EU-DACH', 'EU-Nordics', 'APAC-JP'] as const;

const EXCEPTION_TYPES = [
  'status_conflict',
  'due_date_risk',
  'owner_mismatch',
  'quantity_drift',
] as const;
type ExceptionType = (typeof EXCEPTION_TYPES)[number] | 'none';

const NUM_CUSTOMERS = 75;
const NUM_ORDERS = 720;
const CONFLICTS_PER_TYPE = 8;

type Customer = {
  id: string;
  name: string;
  tier: Tier;
  region: (typeof REGIONS)[number];
  primary_owner: (typeof OWNERS)[number];
  source_a_customer_id: string;
  source_b_customer_id: string;
};

type OrderRow = {
  order_id: string;
  customer_id: string;
  external_po: string;
  status: string;
  due_date: string;
  owner: string;
  quantity: number;
  unit_price: number;
};

type OrderPair = {
  external_po: string;
  a: OrderRow;
  b: OrderRow;
  exception_type: ExceptionType;
};

function pad(n: number, width: number): string {
  return n.toString().padStart(width, '0');
}

function isoDate(d: Date): string {
  // Date-only ISO form (YYYY-MM-DD). The Unified ontology stores due_date as a
  // calendar date, not a timestamp — see docs/architecture.md §4.1.
  return d.toISOString().slice(0, 10);
}

function assertDefined<T>(value: T | undefined, what: string): asserts value is T {
  // noUncheckedIndexedAccess (tsconfig.base.json) forces explicit narrowing
  // after array indexing. This helper documents the invariant: the index is
  // constructed from the array's own bounds and cannot be out of range.
  if (value === undefined) {
    throw new Error(`invariant violated: ${what} was undefined`);
  }
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  // Quote-and-escape per RFC 4180 when the cell contains a separator or quote.
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv<T extends Record<string, unknown>>(rows: T[], columns: readonly (keyof T)[]): string {
  const header = columns.join(',');
  const body = rows.map((r) => columns.map((c) => csvCell(r[c])).join(',')).join('\n');
  return `${header}\n${body}\n`;
}

faker.seed(SEED);

const customers: Customer[] = [];
for (let i = 0; i < NUM_CUSTOMERS; i++) {
  customers.push({
    id: `CUST-${pad(i + 1, 4)}`,
    name: faker.company.name(),
    tier: faker.helpers.weightedArrayElement([
      { weight: 6, value: 'standard' },
      { weight: 3, value: 'gold' },
      { weight: 1, value: 'platinum' },
    ]),
    region: faker.helpers.arrayElement(REGIONS),
    primary_owner: faker.helpers.arrayElement(OWNERS),
    source_a_customer_id: `A_CID_${pad(i + 1, 5)}`,
    source_b_customer_id: `BCID-${pad(1000 + i, 6)}`,
  });
}

const pairs: OrderPair[] = [];
for (let i = 0; i < NUM_ORDERS; i++) {
  const customer = faker.helpers.arrayElement(customers);
  const externalPo = `PO-${faker.string.alphanumeric({ length: 8, casing: 'upper' })}`;
  const status = faker.helpers.arrayElement(STATUSES);
  const dueDate = isoDate(
    faker.date.between({ from: '2026-05-25T00:00:00Z', to: '2026-09-01T00:00:00Z' }),
  );
  const owner = faker.helpers.arrayElement(OWNERS);
  const quantity = faker.number.int({ min: 1, max: 500 });
  const unitPrice = parseFloat(
    faker.number.float({ min: 9.99, max: 999.99, fractionDigits: 2 }).toFixed(2),
  );

  const a: OrderRow = {
    order_id: `ORD-A-${pad(i + 1, 6)}`,
    customer_id: customer.source_a_customer_id,
    external_po: externalPo,
    status,
    due_date: dueDate,
    owner,
    quantity,
    unit_price: unitPrice,
  };
  const b: OrderRow = {
    order_id: `ORD-B-${pad(i + 1, 6)}`,
    customer_id: customer.source_b_customer_id,
    external_po: externalPo,
    status,
    due_date: dueDate,
    owner,
    quantity,
    unit_price: unitPrice,
  };
  pairs.push({ external_po: externalPo, a, b, exception_type: 'none' });
}

// Seed the four exception types. Strided indices guarantee distinct pairs so
// no row ends up carrying two conflicts at once — keeps the eval cases clean.
const totalConflicts = CONFLICTS_PER_TYPE * EXCEPTION_TYPES.length;
const stride = Math.floor(NUM_ORDERS / totalConflicts);
const conflictAssignments: Array<{ index: number; type: ExceptionType }> = [];
for (let t = 0; t < EXCEPTION_TYPES.length; t++) {
  const exceptionType = EXCEPTION_TYPES[t];
  assertDefined(exceptionType, `EXCEPTION_TYPES[${t}]`);
  for (let k = 0; k < CONFLICTS_PER_TYPE; k++) {
    // Offset by 5 so the first few orders stay clean — useful for spot-checking
    // the "happy path" reconciliation case.
    const index = 5 + (t * CONFLICTS_PER_TYPE + k) * stride;
    conflictAssignments.push({ index, type: exceptionType });
  }
}

for (const { index, type } of conflictAssignments) {
  const pair = pairs[index];
  assertDefined(pair, `pair at index ${index}`);
  pair.exception_type = type;

  switch (type) {
    case 'status_conflict': {
      // Flip B's status to anything other than A's. The router in §5.2 should
      // recognise this as a status_conflict regardless of direction.
      const other = STATUSES.filter((s) => s !== pair.a.status);
      pair.b.status = faker.helpers.arrayElement(other);
      break;
    }
    case 'due_date_risk': {
      // Move A's due_date into the past (relative to TODAY) so the SLA-risk
      // signal is unambiguous. B keeps its forward-looking date.
      const daysPast = faker.number.int({ min: 1, max: 21 });
      const past = new Date(TODAY);
      past.setUTCDate(past.getUTCDate() - daysPast);
      pair.a.due_date = isoDate(past);
      break;
    }
    case 'owner_mismatch': {
      const otherOwners = OWNERS.filter((o) => o !== pair.a.owner);
      pair.b.owner = faker.helpers.arrayElement(otherOwners);
      break;
    }
    case 'quantity_drift': {
      // Drift between 15% and 45%, in either direction, but never below 1.
      const driftPct = faker.number.float({ min: 0.15, max: 0.45, fractionDigits: 2 });
      const sign = faker.helpers.arrayElement([-1, 1] as const);
      const delta = Math.max(1, Math.round(pair.a.quantity * driftPct * sign));
      pair.b.quantity = Math.max(1, pair.a.quantity + delta);
      break;
    }
    case 'none':
      throw new Error('unreachable: conflict assignment cannot be "none"');
  }
}

// Sort outputs by primary key for byte-stable CSVs. Insertion order is already
// stable here, but sorting makes the property explicit and survives refactors.
pairs.sort((x, y) => x.a.order_id.localeCompare(y.a.order_id));
customers.sort((x, y) => x.id.localeCompare(y.id));

const outDir = dirname(fileURLToPath(import.meta.url));

writeFileSync(
  join(outDir, 'customers.csv'),
  toCsv(customers, [
    'id',
    'name',
    'tier',
    'region',
    'primary_owner',
    'source_a_customer_id',
    'source_b_customer_id',
  ]),
);

const ORDER_COLUMNS = [
  'order_id',
  'customer_id',
  'external_po',
  'status',
  'due_date',
  'owner',
  'quantity',
  'unit_price',
] as const;

writeFileSync(
  join(outDir, 'orders_system_a.csv'),
  toCsv(
    pairs.map((p) => p.a),
    ORDER_COLUMNS,
  ),
);

writeFileSync(
  join(outDir, 'orders_system_b.csv'),
  toCsv(
    pairs.map((p) => p.b),
    ORDER_COLUMNS,
  ),
);

const counts = pairs.reduce<Record<string, number>>((acc, p) => {
  acc[p.exception_type] = (acc[p.exception_type] ?? 0) + 1;
  return acc;
}, {});

console.log(`Wrote ${customers.length} customers and ${pairs.length} order pairs.`);
console.log('Exception type counts:', counts);
