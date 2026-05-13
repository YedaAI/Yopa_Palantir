// Given one `UnifiedOrderCandidate`, returns the most-relevant
// `exception_type` or `null` if both sides agree on every reconciled field.
//
// When multiple disagreements coexist on the same candidate, the priority
// order below decides which one materializes. The router agent in
// docs/architecture.md §5.2 expects exactly one type per `OrderException` row;
// stacked exceptions are deferred to v0.2 along with multi-source ingest.
//
// Priority (highest first):
//   1. status_conflict  — most operationally urgent, can block shipping
//   2. due_date_risk    — SLA-affecting; A.due_date moved into the past
//   3. quantity_drift   — financial impact, downstream split likely
//   4. owner_mismatch   — routing only, no customer-visible consequence

import type { ExceptionType, UnifiedOrderCandidate } from '../types';

export type ClassifyOptions = {
  // Reference "now" used by due_date_risk. Passing it in keeps the function
  // pure — the eval harness can replay historical cases with a fixed clock.
  now: Date;
  // Tolerance for `quantity_drift`. Any non-zero delta below this threshold
  // is ignored; the policy guard (functions/policy_checks/allow.splitOrder)
  // handles the floor differently, so this is just a noise filter.
  quantityToleranceAbs?: number;
};

export function classify(
  candidate: UnifiedOrderCandidate,
  options: ClassifyOptions,
): ExceptionType | null {
  const { a, b } = candidate;
  const { now, quantityToleranceAbs = 0 } = options;

  if (a.status !== b.status) {
    return 'status_conflict';
  }

  if (isPast(a.due_date, now) || isPast(b.due_date, now)) {
    return 'due_date_risk';
  }

  if (Math.abs(a.quantity - b.quantity) > quantityToleranceAbs) {
    return 'quantity_drift';
  }

  if (a.owner !== b.owner) {
    return 'owner_mismatch';
  }

  return null;
}

function isPast(dueDate: string, now: Date): boolean {
  // due_date is a calendar date with no time component. Compare against
  // `now`'s calendar date in UTC so the result is timezone-stable; the
  // customer-local-time policy lives only in NotifyCustomer guardrails.
  const today = now.toISOString().slice(0, 10);
  return dueDate < today;
}
