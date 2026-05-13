import { describe, it, expect } from 'vitest';

import type { Customer, SourceOrderRow } from '../types';
import { match } from './match';

// Small builders that keep the test cases readable. The defaults match the
// "no exception" baseline shape produced by sample-data/generate.ts so each
// test only highlights what is intentionally different.

function customer(over: Partial<Customer> = {}): Customer {
  return {
    id: 'CUST-0001',
    name: 'Acme Co',
    tier: 'standard',
    region: 'NA-East',
    primary_owner: 'alex.kim',
    source_a_customer_id: 'A_CID_00001',
    source_b_customer_id: 'BCID-001000',
    ...over,
  };
}

function row(side: 'A' | 'B', over: Partial<SourceOrderRow> = {}): SourceOrderRow {
  return {
    order_id: side === 'A' ? 'ORD-A-000001' : 'ORD-B-000001',
    customer_id: side === 'A' ? 'A_CID_00001' : 'BCID-001000',
    external_po: 'PO-AAAAAAAA',
    status: 'open',
    due_date: '2026-06-01',
    owner: 'alex.kim',
    quantity: 50,
    unit_price: 19.99,
    ...over,
  };
}

describe('match', () => {
  it('joins one A row and one B row sharing customer crosswalk + external_po', () => {
    const result = match({
      customers: [customer()],
      ordersA: [row('A')],
      ordersB: [row('B')],
    });

    expect(result.matched).toHaveLength(1);
    expect(result.unmatched).toHaveLength(0);
    const m = result.matched[0]!;
    expect(m.source_a_ref).toBe('ORD-A-000001');
    expect(m.source_b_ref).toBe('ORD-B-000001');
    expect(m.unified_id).toBe('UO::CUST-0001::PO-AAAAAAAA');
  });

  it('treats two A rows on the same key as ambiguous and unmatched', () => {
    const result = match({
      customers: [customer()],
      ordersA: [row('A'), row('A', { order_id: 'ORD-A-000002' })],
      ordersB: [row('B')],
    });

    expect(result.matched).toHaveLength(0);
    expect(result.unmatched).toHaveLength(3);
    const reasons = result.unmatched.map((u) => u.reason);
    expect(reasons.every((r) => r === 'ambiguous_multiple_a')).toBe(true);
  });

  it('returns no_counterpart when only one side has the key', () => {
    const result = match({
      customers: [customer()],
      ordersA: [row('A')],
      ordersB: [],
    });

    expect(result.matched).toHaveLength(0);
    expect(result.unmatched).toEqual([
      { side: 'a', row: expect.objectContaining({ order_id: 'ORD-A-000001' }), reason: 'no_counterpart' },
    ]);
  });

  it('rejects rows whose source-local customer id is not in the crosswalk', () => {
    const result = match({
      customers: [customer()],
      ordersA: [row('A', { customer_id: 'A_CID_00099' })],
      ordersB: [row('B')],
    });

    expect(result.matched).toHaveLength(0);
    expect(result.unmatched.find((u) => u.side === 'a')?.reason).toBe('unknown_customer');
    expect(result.unmatched.find((u) => u.side === 'b')?.reason).toBe('no_counterpart');
  });

  it('matches across the crosswalk: A uses source_a_customer_id, B uses source_b_customer_id', () => {
    // Different source-local ids that resolve to the same Customer.id is the
    // whole point of the crosswalk; this is the test that proves it works.
    const c = customer({ source_a_customer_id: 'A_X', source_b_customer_id: 'B_Y' });
    const result = match({
      customers: [c],
      ordersA: [row('A', { customer_id: 'A_X' })],
      ordersB: [row('B', { customer_id: 'B_Y' })],
    });

    expect(result.matched).toHaveLength(1);
    expect(result.matched[0]!.customer_id).toBe('CUST-0001');
  });
});
