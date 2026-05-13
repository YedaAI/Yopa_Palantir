// Two policy stubs for v0.1. The full library is a commercial-only concern
// (docs/architecture.md §9 + docs/open-source-scope.md).
// Both stubs return a typed `PolicyResult`; rejections never throw, per the
// task success criterion — the orchestrator threads the rejection into the
// recommendation as `policy_blocked` rather than tripping a try/catch.
//
// Stubs included here, with their architectural anchor:
// - SplitOrder quantity floor of 10 (architecture §5.3 + ontology/actions.md).
// - NotifyCustomer business-hours window 09:00–18:00 in customer-local time.
//
// The other three actions (AssignOwner, UpdateDueDate, EscalateToManager)
// have policy preconditions documented in ontology/actions.md but no v0.1
// code — their guards are trivial enough to live inline in the action
// wrapper itself (typed-actions.ts), and they don't need a separate
// rejection path.

import type { Region } from '../types';

export type PolicyResult =
  | { allow: true }
  | { allow: false; reason: string };

export type SplitOrderPolicyInput = {
  current_quantity: number;
  splits: ReadonlyArray<{ quantity: number }>;
};

export type NotifyCustomerPolicyInput = {
  region: Region;
  // The clock is an input so the eval harness can replay cases against a
  // fixed time without monkey-patching Date.
  now: Date;
};

const QUANTITY_FLOOR = 10;
const BUSINESS_START_HOUR = 9;
const BUSINESS_END_HOUR = 18;

// Crude UTC offset per region. DST is ignored deliberately — the architecture
// (§9) lists "policy DSL for non-engineers" as a commercial concern, and a
// real tenant would use IANA timezones via Intl. Keeping it as a flat lookup
// here makes the policy unit-testable without timezone tooling.
const REGION_UTC_OFFSET: Record<Region, number> = {
  'NA-East': -5,
  'NA-West': -8,
  'EU-DACH': 1,
  'EU-Nordics': 1,
  'APAC-JP': 9,
};

export function allowSplitOrder(input: SplitOrderPolicyInput): PolicyResult {
  if (input.current_quantity < QUANTITY_FLOOR) {
    return {
      allow: false,
      reason: `SplitOrder requires current quantity >= ${QUANTITY_FLOOR}; got ${input.current_quantity}.`,
    };
  }
  if (input.splits.length < 2) {
    return { allow: false, reason: 'SplitOrder requires at least 2 splits.' };
  }
  const total = input.splits.reduce((sum, s) => sum + s.quantity, 0);
  if (total !== input.current_quantity) {
    return {
      allow: false,
      reason: `Split quantities must sum to ${input.current_quantity}; got ${total}.`,
    };
  }
  if (input.splits.some((s) => s.quantity < 1)) {
    return { allow: false, reason: 'Every split must have quantity >= 1.' };
  }
  return { allow: true };
}

export function allowNotifyCustomer(input: NotifyCustomerPolicyInput): PolicyResult {
  const offset = REGION_UTC_OFFSET[input.region];
  const localHour = (input.now.getUTCHours() + 24 + offset) % 24;
  if (localHour < BUSINESS_START_HOUR || localHour >= BUSINESS_END_HOUR) {
    return {
      allow: false,
      reason: `NotifyCustomer blocked: ${input.region} local hour ${localHour}:00 outside business window ${BUSINESS_START_HOUR}:00–${BUSINESS_END_HOUR}:00.`,
    };
  }
  return { allow: true };
}
