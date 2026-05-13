// Typed wrappers for the five ontology actions. Each requires an
// `approval_task_id` in its parameter type — a caller that omits it fails to
// typecheck, which enforces the "no writeback without an ApprovalTask"
// invariant from docs/architecture.md §4.2 + §6.1 at compile time, not just
// at runtime.
//
// In v0.1 these wrappers return a typed `AuditEvent` describing what *would*
// be written. The real OSDK invocation swaps the implementation for a
// generated-OSDK call while keeping the same signature.
// Callers (UI approval drawer, eval runner) target these wrappers, not OSDK
// directly, so the swap is contained.

import { allowNotifyCustomer, allowSplitOrder, type PolicyResult } from '../policy_checks/allow';
import type { Region } from '../types';

// Shared envelope. Every action records the same audit shape: who approved,
// when applied, before/after diff. Action-specific fields go in `effect`.
export type AuditEvent<TAction extends string, TEffect> = {
  action: TAction;
  target: string;
  approval_task_id: string;
  requested_by: string;
  applied_at: string;
  effect: TEffect;
};

export type CommonActionEnvelope = {
  approval_task_id: string;
  requested_by: string;
  // ISO timestamp the wrapper stamps onto the audit event. Passed in so the
  // function stays pure for the eval harness.
  applied_at: string;
};

// ---- AssignOwner -----------------------------------------------------------

export type AssignOwnerInput = CommonActionEnvelope & {
  unified_order_id: string;
  new_owner: string;
  prior_owner: string;
};

export function assignOwner(
  input: AssignOwnerInput,
): AuditEvent<'AssignOwner', { before: { owner: string }; after: { owner: string } }> {
  return {
    action: 'AssignOwner',
    target: input.unified_order_id,
    approval_task_id: input.approval_task_id,
    requested_by: input.requested_by,
    applied_at: input.applied_at,
    effect: {
      before: { owner: input.prior_owner },
      after: { owner: input.new_owner },
    },
  };
}

// ---- UpdateDueDate ---------------------------------------------------------

export type UpdateDueDateReason =
  | 'supplier_delay'
  | 'customer_request'
  | 'sla_recalibration'
  | 'past_due_correction';

export type UpdateDueDateInput = CommonActionEnvelope & {
  unified_order_id: string;
  new_due_date: string;
  prior_due_date: string;
  reason: UpdateDueDateReason;
};

export function updateDueDate(
  input: UpdateDueDateInput,
): AuditEvent<
  'UpdateDueDate',
  { before: { due_date: string }; after: { due_date: string; reason: UpdateDueDateReason } }
> {
  return {
    action: 'UpdateDueDate',
    target: input.unified_order_id,
    approval_task_id: input.approval_task_id,
    requested_by: input.requested_by,
    applied_at: input.applied_at,
    effect: {
      before: { due_date: input.prior_due_date },
      after: { due_date: input.new_due_date, reason: input.reason },
    },
  };
}

// ---- SplitOrder ------------------------------------------------------------

export type SplitChild = { quantity: number; due_date: string; owner: string };

export type SplitOrderInput = CommonActionEnvelope & {
  unified_order_id: string;
  prior: { quantity: number; due_date: string; owner: string };
  splits: ReadonlyArray<SplitChild>;
};

export type SplitOrderError = { kind: 'policy_blocked'; reason: string };

export function splitOrder(
  input: SplitOrderInput,
):
  | AuditEvent<
      'SplitOrder',
      {
        before: { quantity: number; due_date: string; owner: string };
        after: { children: ReadonlyArray<SplitChild> };
      }
    >
  | SplitOrderError {
  // SplitOrder runs its policy guard inline because the architecture's
  // §5.3 ordering puts policy *before* approval. This wrapper is the last
  // line before OSDK, so a callable-typed error here keeps the surface
  // narrow without needing a try/catch in the orchestrator.
  const guard: PolicyResult = allowSplitOrder({
    current_quantity: input.prior.quantity,
    splits: input.splits,
  });
  if (guard.allow === false) {
    return { kind: 'policy_blocked', reason: guard.reason };
  }
  return {
    action: 'SplitOrder',
    target: input.unified_order_id,
    approval_task_id: input.approval_task_id,
    requested_by: input.requested_by,
    applied_at: input.applied_at,
    effect: {
      before: input.prior,
      after: { children: input.splits },
    },
  };
}

// ---- EscalateToManager -----------------------------------------------------

export type EscalateToManagerInput = CommonActionEnvelope & {
  exception_id: string;
  justification: string;
  recommended_manager?: string;
};

export function escalateToManager(
  input: EscalateToManagerInput,
): AuditEvent<
  'EscalateToManager',
  {
    before: { state: 'open' | 'in_review'; owner_role: 'analyst' };
    after: { state: 'in_review'; owner_role: 'manager'; recommended_manager?: string };
  }
> {
  return {
    action: 'EscalateToManager',
    target: input.exception_id,
    approval_task_id: input.approval_task_id,
    requested_by: input.requested_by,
    applied_at: input.applied_at,
    effect: {
      before: { state: 'open', owner_role: 'analyst' },
      after: {
        state: 'in_review',
        owner_role: 'manager',
        ...(input.recommended_manager !== undefined
          ? { recommended_manager: input.recommended_manager }
          : {}),
      },
    },
  };
}

// ---- NotifyCustomer --------------------------------------------------------

export type NotifyChannel = 'email' | 'portal' | 'phone_callback';
export type NotifyTemplateId =
  | 'due_date_shift'
  | 'split_announce'
  | 'owner_change'
  | 'risk_advisory';

export type NotifyCustomerInput = CommonActionEnvelope & {
  customer_id: string;
  region: Region;
  channel: NotifyChannel;
  template_id: NotifyTemplateId;
  variables: Readonly<Record<string, string | number>>;
};

export type NotifyCustomerError = { kind: 'policy_blocked'; reason: string };

export function notifyCustomer(
  input: NotifyCustomerInput,
):
  | AuditEvent<
      'NotifyCustomer',
      {
        before: Record<string, never>;
        after: {
          channel: NotifyChannel;
          template_id: NotifyTemplateId;
          variables: Readonly<Record<string, string | number>>;
          dispatched_at: string;
        };
      }
    >
  | NotifyCustomerError {
  const guard: PolicyResult = allowNotifyCustomer({
    region: input.region,
    now: new Date(input.applied_at),
  });
  if (guard.allow === false) {
    return { kind: 'policy_blocked', reason: guard.reason };
  }
  return {
    action: 'NotifyCustomer',
    target: input.customer_id,
    approval_task_id: input.approval_task_id,
    requested_by: input.requested_by,
    applied_at: input.applied_at,
    effect: {
      before: {},
      after: {
        channel: input.channel,
        template_id: input.template_id,
        variables: input.variables,
        dispatched_at: input.applied_at,
      },
    },
  };
}
