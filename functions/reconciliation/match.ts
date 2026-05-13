// Joins source-A and source-B orders into `UnifiedOrderCandidate` rows using
// the (unified_customer_id, external_po) composite key. The customer
// crosswalk lives on the `Customer` record (ontology/objects.md), so this
// function takes the customer set as an input and resolves source-local
// customer ids to the unified `Customer.id` before joining.
//
// Ambiguous matches (multiple rows on either side sharing the same key) are
// reported as unmatched with a typed `reason`, not silently picked. The
// architecture's first invariant — "every recommendation has citations"
// (docs/architecture.md §6.1) — depends on each unified candidate having
// exactly one row from each side; merging multiple would obscure provenance.

import type {
  Customer,
  SourceOrderRow,
  UnifiedOrderCandidate,
  UnmatchedRow,
} from '../types';

export type MatchInput = {
  customers: readonly Customer[];
  ordersA: readonly SourceOrderRow[];
  ordersB: readonly SourceOrderRow[];
};

export type MatchResult = {
  matched: UnifiedOrderCandidate[];
  unmatched: UnmatchedRow[];
};

function buildCustomerCrosswalk(customers: readonly Customer[]): {
  byA: Map<string, Customer>;
  byB: Map<string, Customer>;
} {
  const byA = new Map<string, Customer>();
  const byB = new Map<string, Customer>();
  for (const c of customers) {
    byA.set(c.source_a_customer_id, c);
    byB.set(c.source_b_customer_id, c);
  }
  return { byA, byB };
}

function unifiedKey(customerId: string, externalPo: string): string {
  // Deterministic, human-inspectable key. Used both as a hash map key and as
  // the unified id surfaced on `UnifiedOrderCandidate`.
  return `UO::${customerId}::${externalPo}`;
}

export function match(input: MatchInput): MatchResult {
  const { customers, ordersA, ordersB } = input;
  const { byA, byB } = buildCustomerCrosswalk(customers);

  // Indexes keyed by unified key. Values are arrays because a given key may
  // legitimately have one row per side; ambiguity is when an array length
  // exceeds 1 on either side.
  const indexA = new Map<string, SourceOrderRow[]>();
  const indexB = new Map<string, SourceOrderRow[]>();
  const unmatched: UnmatchedRow[] = [];

  for (const row of ordersA) {
    const customer = byA.get(row.customer_id);
    if (!customer) {
      unmatched.push({ side: 'a', row, reason: 'unknown_customer' });
      continue;
    }
    const key = unifiedKey(customer.id, row.external_po);
    const bucket = indexA.get(key) ?? [];
    bucket.push(row);
    indexA.set(key, bucket);
  }

  for (const row of ordersB) {
    const customer = byB.get(row.customer_id);
    if (!customer) {
      unmatched.push({ side: 'b', row, reason: 'unknown_customer' });
      continue;
    }
    const key = unifiedKey(customer.id, row.external_po);
    const bucket = indexB.get(key) ?? [];
    bucket.push(row);
    indexB.set(key, bucket);
  }

  const matched: UnifiedOrderCandidate[] = [];
  const seenKeys = new Set<string>([...indexA.keys(), ...indexB.keys()]);

  for (const key of seenKeys) {
    const aRows = indexA.get(key) ?? [];
    const bRows = indexB.get(key) ?? [];

    if (aRows.length > 1) {
      // Ambiguity on the A side — every A row + every B row for this key is
      // unmatched. Sending them to unmatched keeps the architecture's "no
      // silent picks" invariant intact.
      for (const r of aRows) unmatched.push({ side: 'a', row: r, reason: 'ambiguous_multiple_a' });
      for (const r of bRows) unmatched.push({ side: 'b', row: r, reason: 'ambiguous_multiple_a' });
      continue;
    }
    if (bRows.length > 1) {
      for (const r of aRows) unmatched.push({ side: 'a', row: r, reason: 'ambiguous_multiple_b' });
      for (const r of bRows) unmatched.push({ side: 'b', row: r, reason: 'ambiguous_multiple_b' });
      continue;
    }

    const a = aRows[0];
    const b = bRows[0];
    if (a && b) {
      matched.push({
        unified_id: key,
        customer_id: key.split('::')[1] ?? '',
        external_po: a.external_po,
        source_a_ref: a.order_id,
        source_b_ref: b.order_id,
        a,
        b,
      });
    } else if (a) {
      unmatched.push({ side: 'a', row: a, reason: 'no_counterpart' });
    } else if (b) {
      unmatched.push({ side: 'b', row: b, reason: 'no_counterpart' });
    }
  }

  // Stable output order — the runner harness (Phase 6) compares results by
  // index for diff output, so the order must be deterministic.
  matched.sort((x, y) => x.unified_id.localeCompare(y.unified_id));
  unmatched.sort((x, y) => x.row.order_id.localeCompare(y.row.order_id));

  return { matched, unmatched };
}
