// Output schema for logic/recommend_action. Companion to `spec.md` and
// `prompt.md` in this folder. The shim validates the model's JSON response
// against this schema; failures trigger one retry with the validation error
// appended to the prompt (architecture §6.2).
//
// The `recommendations` field is a discriminated union on `action_type` so
// each action gets its own typed `payload`. That mirrors `ontology/actions.md`
// 1:1 and lets the approval drawer (task 4.5) destructure without casts.

import { z } from 'zod';

const citation = z.object({
  source: z.enum(['a', 'b', 'customer', 'policy']),
  ref: z.string().min(1),
  field: z.string().min(1),
});

const baseRecommendation = z.object({
  rationale: z.string().min(1),
  citations: z.array(citation).min(1),
  risk_notes: z.string(),
  score: z.number().min(0).max(1),
  policy_blocked: z.boolean().default(false),
});

const assignOwnerPayload = z.object({
  unified_order_id: z.string().min(1),
  new_owner: z.string().min(1),
});

const updateDueDatePayload = z.object({
  unified_order_id: z.string().min(1),
  new_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.enum(['supplier_delay', 'customer_request', 'sla_recalibration', 'past_due_correction']),
});

const splitChild = z.object({
  quantity: z.number().int().min(1),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  owner: z.string().min(1),
});

const splitOrderPayload = z.object({
  unified_order_id: z.string().min(1),
  splits: z.array(splitChild).min(2).max(8),
});

const escalateToManagerPayload = z.object({
  exception_id: z.string().min(1),
  justification: z.string().min(1),
  recommended_manager: z.string().optional(),
});

const notifyCustomerPayload = z.object({
  customer_id: z.string().min(1),
  channel: z.enum(['email', 'portal', 'phone_callback']),
  template_id: z.enum(['due_date_shift', 'split_announce', 'owner_change', 'risk_advisory']),
  variables: z.record(z.union([z.string(), z.number()])),
});

export const recommendation = z.discriminatedUnion('action_type', [
  baseRecommendation.extend({
    action_type: z.literal('AssignOwner'),
    payload: assignOwnerPayload,
  }),
  baseRecommendation.extend({
    action_type: z.literal('UpdateDueDate'),
    payload: updateDueDatePayload,
  }),
  baseRecommendation.extend({
    action_type: z.literal('SplitOrder'),
    payload: splitOrderPayload,
  }),
  baseRecommendation.extend({
    action_type: z.literal('EscalateToManager'),
    payload: escalateToManagerPayload,
  }),
  baseRecommendation.extend({
    action_type: z.literal('NotifyCustomer'),
    payload: notifyCustomerPayload,
  }),
]);

export const recommendActionOutput = z.object({
  exception_id: z.string().min(1),
  missing_evidence: z.boolean(),
  recommendations: z.array(recommendation).min(1).max(5),
});

export type Recommendation = z.infer<typeof recommendation>;
export type RecommendActionOutput = z.infer<typeof recommendActionOutput>;
