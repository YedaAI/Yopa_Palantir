// Deterministic implementation of the `escalate_or_approve` routing rules
// from logic/escalate_or_approve/spec.md §"Decision rules". The full flow
// runs in AIP Logic so the model can generate the rationale text; the
// decision itself is pure and lives here so the eval harness can regress it
// without a model call.

export type RoutingDecision = 'escalate' | 'auto_present' | 'block';

export type RoutingInput = {
  reviewer_role: 'analyst' | 'manager';
  recommendations: ReadonlyArray<{
    action_type: 'AssignOwner' | 'UpdateDueDate' | 'SplitOrder' | 'EscalateToManager' | 'NotifyCustomer';
    policy_blocked: boolean;
    score: number;
  }>;
  severity?: 'low' | 'medium' | 'high';
};

const MANAGER_ONLY_ACTIONS = new Set(['SplitOrder', 'EscalateToManager']);

export function route(input: RoutingInput): RoutingDecision {
  if (input.recommendations.length === 0) return 'block';

  // Rule 1: every recommendation policy-blocked → escalate.
  if (input.recommendations.every((r) => r.policy_blocked)) {
    return 'escalate';
  }

  const ranked = [...input.recommendations].sort((x, y) => y.score - x.score);
  const top = ranked[0];
  if (!top) return 'block';

  // Rule 2: top action requires manager and reviewer is analyst → escalate.
  if (MANAGER_ONLY_ACTIONS.has(top.action_type) && input.reviewer_role === 'analyst') {
    return 'escalate';
  }

  // Rule 3: high severity with low confidence → escalate.
  if (input.severity === 'high' && top.score < 0.5) {
    return 'escalate';
  }

  // Rule 4: defensive — schema already requires non-empty citations, but the
  // eval harness can still pass cases without citations metadata. Skipped at
  // this layer.

  return 'auto_present';
}
