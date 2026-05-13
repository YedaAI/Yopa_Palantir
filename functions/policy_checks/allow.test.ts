import { describe, it, expect } from 'vitest';

import { allowNotifyCustomer, allowSplitOrder } from './allow';

describe('allowSplitOrder', () => {
  it('allows a clean two-way split above the quantity floor', () => {
    const result = allowSplitOrder({
      current_quantity: 100,
      splits: [{ quantity: 60 }, { quantity: 40 }],
    });
    expect(result).toEqual({ allow: true });
  });

  it('blocks splits below the quantity floor of 10', () => {
    const result = allowSplitOrder({
      current_quantity: 8,
      splits: [{ quantity: 4 }, { quantity: 4 }],
    });
    expect(result.allow).toBe(false);
    // Reason is a typed string; just confirm it references the floor.
    if (result.allow === false) {
      expect(result.reason).toContain('>= 10');
    }
  });

  it('blocks splits that do not conserve total quantity', () => {
    const result = allowSplitOrder({
      current_quantity: 100,
      splits: [{ quantity: 60 }, { quantity: 30 }],
    });
    expect(result.allow).toBe(false);
  });

  it('blocks single-element splits — a split needs at least two pieces', () => {
    const result = allowSplitOrder({
      current_quantity: 100,
      splits: [{ quantity: 100 }],
    });
    expect(result.allow).toBe(false);
  });
});

describe('allowNotifyCustomer', () => {
  it('allows mid-morning NA-East (UTC-5)', () => {
    // 15:00 UTC → 10:00 NA-East
    const result = allowNotifyCustomer({
      region: 'NA-East',
      now: new Date('2026-05-11T15:00:00Z'),
    });
    expect(result).toEqual({ allow: true });
  });

  it('blocks early-morning NA-East (UTC-5) before 09:00 local', () => {
    // 12:00 UTC → 07:00 NA-East
    const result = allowNotifyCustomer({
      region: 'NA-East',
      now: new Date('2026-05-11T12:00:00Z'),
    });
    expect(result.allow).toBe(false);
  });

  it('blocks evening APAC-JP after 18:00 local', () => {
    // 13:00 UTC → 22:00 APAC-JP (UTC+9)
    const result = allowNotifyCustomer({
      region: 'APAC-JP',
      now: new Date('2026-05-11T13:00:00Z'),
    });
    expect(result.allow).toBe(false);
    if (result.allow === false) {
      expect(result.reason).toContain('APAC-JP');
    }
  });
});
