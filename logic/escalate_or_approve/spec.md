# `escalate_or_approve` — spec

AIP Logic flow that decides what the operator app should *do* with a recommendation set: present it for approval, escalate to a manager, or block it entirely. Sits between `recommend_action` and the approval drawer.

## Inputs

| Name | Source | Notes |
|---|---|---|
| `exception` | `OrderException` row | `severity` and `state` drive the decision. |
| `recommendations` | `RecommendActionOutput.recommendations` | Already validated against the schema. |
| `reviewer_role` | enum `analyst \| manager` | From session; never inferred from the input. |

## Output

Conforms to `schema.ts` (`EscalateOrApproveOutput`):

- `exception_id`
- `decision`: `escalate | auto_present | block`
- `rationale`
- `manager_role_required: boolean`

## Decision rules

| Condition | `decision` | Notes |
|---|---|---|
| Every recommendation has `policy_blocked: true` | `escalate` | The architectural escape hatch from §6.2. |
| Top recommendation's `action_type` requires `manager` (see `ontology/permissions.md`) and `reviewer_role = analyst` | `escalate` | Manager-only action lands in the manager queue, not the analyst's drawer. |
| `exception.severity = high` and top score < 0.5 | `escalate` | Low-confidence high-severity is also a manager call. |
| No recommendation has the required citations (defensive double-check — schema enforces non-empty) | `block` | Surfaces "no recommendation available." |
| Otherwise | `auto_present` | Operator sees the drawer. |

`manager_role_required` is true whenever `decision = escalate` for the manager-action reason; false otherwise. The operator app reads it to label the routing reason in the inbox.

## Allowed function calls

None — this flow is a pure router. All inputs are already in memory by the time it runs.

## Failure handling

- **Schema-invalid output** → retry once. Second failure: default to `escalate` with `rationale: "schema validation failed; routing to manager by default"`. The architecture's bias toward escalation on failure (§6.2) drives this default.

## Pattern map

- **Routing** — this flow's core shape.
- **Guardrails** — last-line check that the schema-and-policy story actually adds up before the operator sees anything.
- **Human-in-the-loop** — `auto_present` is the only path that reaches the approval drawer; the other two outcomes never present an executable action to a non-manager.
