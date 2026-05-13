import { describe, it, expect } from 'vitest';

import type { SourceOrderRow, UnifiedOrderCandidate } from '../types';
import { classify } from './classify';

const NOW = new Date('2026-05-11T12:00:00Z');

function side(over: Partial<SourceOrderRow> = {}): SourceOrderRow {
  return {
    order_id: 'ORD-A-000001',
    customer_id: 'A_CID_00001',
    external_po: 'PO-AAAAAAAA',
    status: 'open',
    due_date: '2026-06-01',
    owner: 'alex.kim',
    quantity: 50,
    unit_price: 19.99,
    ...over,
  };
}

function candidate(aOver: Partial<SourceOrderRow>, bOver: Partial<SourceOrderRow>): UnifiedOrderCandidate {
  const a = side(aOver);
  const b = side({ order_id: 'ORD-B-000001', customer_id: 'BCID-001000', ...bOver });
  return {
    unified_id: 'UO::CUST-0001::PO-AAAAAAAA',
    customer_id: 'CUST-0001',
    external_po: 'PO-AAAAAAAA',
    source_a_ref: a.order_id,
    source_b_ref: b.order_id,
    a,
    b,
  };
}

describe('classify', () => {
  it('returns status_conflict when statuses differ', () => {
    const result = classify(candidate({ status: 'shipped' }, { status: 'open' }), { now: NOW });
    expect(result).toBe('status_conflict');
  });

  it('returns due_date_risk when either due_date is in the past relative to `now`', () => {
    const result = classify(candidate({ due_date: '2026-04-30' }, {}), { now: NOW });
    expect(result).toBe('due_date_risk');
  });

  it('returns quantity_drift when quantities differ beyond tolerance', () => {
    const result = classify(candidate({ quantity: 100 }, { quantity: 50 }), { now: NOW });
    expect(result).toBe('quantity_drift');
  });

  it('returns owner_mismatch when only the owner differs', () => {
    const result = classify(candidate({ owner: 'priya.patel' }, {}), { now: NOW });
    expect(result).toBe('owner_mismatch');
  });

  it('returns null when both sides agree on every reconciled field', () => {
    const result = classify(candidate({}, {}), { now: NOW });
    expect(result).toBeNull();
  });

  it('prefers status_conflict over lower-priority disagreements when both are present', () => {
    // status differs *and* owner differs — status wins per the documented
    // priority order in the implementation file.
    const result = classify(
      candidate({ status: 'shipped', owner: 'priya.patel' }, { status: 'open' }),
      { now: NOW },
    );
    expect(result).toBe('status_conflict');
  });
});
