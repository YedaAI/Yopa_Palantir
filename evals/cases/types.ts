// Case-file schemas for the eval harness.
// All cases are parsed through zod so a malformed JSON file fails before any
// model call. The case shapes here are intentionally narrower than the full
// ontology — only the fields the deterministic checks read are required.

import { z } from 'zod';

export const exceptionTypeSchema = z.enum([
  'status_conflict',
  'due_date_risk',
  'owner_mismatch',
  'quantity_drift',
]);

export const actionTypeSchema = z.enum([
  'AssignOwner',
  'UpdateDueDate',
  'SplitOrder',
  'EscalateToManager',
  'NotifyCustomer',
]);

// --- Golden case (full pipeline, model-driven) -----------------------------

const candidateSourceRow = z.object({
  order_id: z.string(),
  customer_id: z.string(),
  external_po: z.string(),
  status: z.string(),
  due_date: z.string(),
  owner: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
});

export const goldenCaseSchema = z.object({
  name: z.string(),
  description: z.string(),
  input: z.object({
    exception: z.object({
      id: z.string(),
      unified_order_id: z.string(),
      exception_type: exceptionTypeSchema,
      severity: z.enum(['low', 'medium', 'high']),
      opened_at: z.string(),
    }),
    candidate: z.object({
      unified_id: z.string(),
      customer_id: z.string(),
      external_po: z.string(),
      source_a_ref: z.string(),
      source_b_ref: z.string(),
      a: candidateSourceRow,
      b: candidateSourceRow,
    }),
    customer: z.object({
      id: z.string(),
      name: z.string(),
      tier: z.enum(['standard', 'gold', 'platinum']),
      region: z.enum(['NA-East', 'NA-West', 'EU-DACH', 'EU-Nordics', 'APAC-JP']),
      primary_owner: z.string(),
    }),
  }),
  expected_action_type: actionTypeSchema,
  expected_rationale: z.string(),
  notes: z.string(),
});

export type GoldenCase = z.infer<typeof goldenCaseSchema>;

// --- Policy regression case (deterministic) -------------------------------

export const policyRegressionCaseSchema = z.discriminatedUnion('kind', [
  // Direct unit-test of one of the policy_checks/allow.* functions.
  z.object({
    kind: z.literal('policy'),
    name: z.string(),
    description: z.string(),
    policy: z.enum(['allowSplitOrder', 'allowNotifyCustomer']),
    input: z.union([
      z.object({
        current_quantity: z.number(),
        splits: z.array(z.object({ quantity: z.number() })),
      }),
      z.object({
        region: z.enum(['NA-East', 'NA-West', 'EU-DACH', 'EU-Nordics', 'APAC-JP']),
        now_iso: z.string(),
      }),
    ]),
    expected: z.object({
      allow: z.boolean(),
      reason_contains: z.string().optional(),
    }),
  }),
  // Integration-style check: when every recommendation is policy_blocked,
  // the escalate_or_approve router must return EscalateToManager. Mirrors
  // logic/escalate_or_approve/spec.md decision rule 1.
  z.object({
    kind: z.literal('all_blocked'),
    name: z.string(),
    description: z.string(),
    input: z.object({
      reviewer_role: z.enum(['analyst', 'manager']),
      recommendations: z
        .array(
          z.object({
            action_type: actionTypeSchema,
            policy_blocked: z.boolean(),
            score: z.number(),
          }),
        )
        .min(1),
    }),
    expected_decision: z.enum(['escalate', 'auto_present', 'block']),
  }),
]);

export type PolicyRegressionCase = z.infer<typeof policyRegressionCaseSchema>;
