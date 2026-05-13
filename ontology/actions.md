# Ontology actions

The five writeback actions Yopa is allowed to invoke. Backbone rules from `docs/architecture.md` §4.2:

- Every action takes a **typed payload** — no free-form fields the model can populate.
- Every action runs its **policy precondition** (a function in `functions/policy_checks/`) before applying.
- Every action requires an `approval_task_id` whose `ApprovalTask.decision = approved`.
- Every action emits an **audit event** the operator app surfaces in the audit-trail screen. The event is a separate row from the `ApprovalTask` — the task records the human decision, the event records the applied effect (before/after diff, applied-at timestamp, action id).

LLM output never names an action directly. `logic/recommend_action` produces a `RecommendedResolution` with `action_type` and `payload`; the operator app constructs the action call from that after approval through OSDK.

## Common payload fields

Present on every action below; documented once here.

| Field | Type | Description |
|---|---|---|
| `approval_task_id` | string | FK to `ApprovalTask.id`. Action invocation fails if the referenced task is missing or has `decision != approved`. |
| `requested_by` | string | Operator handle from the session. Recorded on the audit event alongside the action's effect. |

The `action_type`-specific payload fields are documented per-action below.

## Action: `AssignOwner`

Reassigns ownership of a `UnifiedOrder` to a different analyst or manager. Used to resolve `owner_mismatch` exceptions and to route stuck orders.

**Payload (action-specific)**

| Field | Type | Description |
|---|---|---|
| `unified_order_id` | string | Target `UnifiedOrder.id`. |
| `new_owner` | string | Owner handle. Must exist in the owner pool (`functions/reconciliation` keeps the canonical pool). |

**Policy precondition**

`functions/policy_checks/allow.assignOwner(payload)`:

- `new_owner` is a non-empty string that appears in the owner pool.
- `new_owner` differs from the current `UnifiedOrder.owner` (otherwise it is a no-op).

Returns `{ allow: true }` on pass, `{ allow: false, reason: string }` on fail.

**Audit event**

| Field | Value |
|---|---|
| `action` | `AssignOwner` |
| `target` | `unified_order_id` |
| `before` | `{ owner: <prior> }` |
| `after` | `{ owner: <new_owner> }` |
| `approval_task_id` | as supplied |
| `applied_at` | timestamp |

## Action: `UpdateDueDate`

Sets a new `due_date` on the `UnifiedOrder`. Used to resolve `due_date_risk` exceptions where the existing date is past due or where downstream constraints (customer SLA, supplier ETA) have shifted.

**Payload (action-specific)**

| Field | Type | Description |
|---|---|---|
| `unified_order_id` | string | Target `UnifiedOrder.id`. |
| `new_due_date` | date (`YYYY-MM-DD`) | The replacement due date. |
| `reason` | enum `supplier_delay \| customer_request \| sla_recalibration \| past_due_correction` | Coarse-grained categorization for downstream reporting. |

**Policy precondition**

`functions/policy_checks/allow.updateDueDate(payload, now)`:

- `new_due_date` is not in the past (relative to the operator's local date).
- `new_due_date` is no more than 365 days beyond `now`.
- `new_due_date` differs from the current `UnifiedOrder.due_date`.

**Audit event**

| Field | Value |
|---|---|
| `action` | `UpdateDueDate` |
| `target` | `unified_order_id` |
| `before` | `{ due_date: <prior> }` |
| `after` | `{ due_date: <new_due_date>, reason }` |

## Action: `SplitOrder`

Breaks a `UnifiedOrder` into two or more child orders. Used when a single order needs partial fulfillment, partial cancellation, or a split-shipment with different due dates per portion.

**Payload (action-specific)**

| Field | Type | Description |
|---|---|---|
| `unified_order_id` | string | Target `UnifiedOrder.id`. |
| `splits` | array of struct `{ quantity: integer; due_date: date; owner: string }` | Each element becomes a new child `UnifiedOrder`. Minimum length 2. |

**Policy precondition**

`functions/policy_checks/allow.splitOrder(payload, currentOrder)`:

- `currentOrder.quantity >= 10` — the **quantity floor** invariant from `docs/architecture.md` §5.3. Splits below the floor are blocked because the operational overhead exceeds the value.
- `sum(splits[].quantity) === currentOrder.quantity` — splits must conserve the original quantity.
- `splits[].quantity >= 1` for every entry.
- `splits.length >= 2` and `splits.length <= 8` (cap on fragmentation).
- Every `splits[].owner` is in the owner pool.

**Audit event**

| Field | Value |
|---|---|
| `action` | `SplitOrder` |
| `target` | `unified_order_id` |
| `before` | `{ quantity: <prior>, due_date: <prior>, owner: <prior> }` |
| `after` | `{ children: [{ unified_order_id, quantity, due_date, owner }, ...] }` |

## Action: `EscalateToManager`

Moves an `OrderException` into a manager-owned queue. Required by `docs/architecture.md` §6.2 when **all** candidate recommendations were policy-blocked — the agent surfaces a managerial decision rather than presenting nothing. Also used voluntarily by analysts on high-risk customers.

**Payload (action-specific)**

| Field | Type | Description |
|---|---|---|
| `exception_id` | string | Target `OrderException.id` (not `unified_order_id` — the escalation attaches to the exception, since the same `UnifiedOrder` may have multiple). |
| `justification` | string | One- or two-sentence reason. Surfaced verbatim in the manager queue. |
| `recommended_manager` | string (optional) | Suggested handle. The receiving manager is free to reassign. |

**Policy precondition**

`functions/policy_checks/allow.escalateToManager(payload, recommendations)`:

- Either every entry in `recommendations` for this exception has a prior `policy_blocked` flag, **or** the exception `severity = high`.
- `justification` is non-empty.

This guards against frivolous escalation while keeping the §6.2 "all candidates blocked → escalate" path open by construction.

**Audit event**

| Field | Value |
|---|---|
| `action` | `EscalateToManager` |
| `target` | `exception_id` |
| `before` | `{ state: <prior>, owner_role: analyst }` |
| `after` | `{ state: in_review, owner_role: manager, recommended_manager? }` |

## Action: `NotifyCustomer`

Sends an outbound communication to the customer's account contact. Used for due-date changes that require customer-side acknowledgement and for proactive risk notifications.

**Payload (action-specific)**

| Field | Type | Description |
|---|---|---|
| `customer_id` | string | Target `Customer.id`. |
| `channel` | enum `email \| portal \| phone_callback` | Delivery channel. `phone_callback` enqueues a call task; v0.1 stops at the queue write. |
| `template_id` | enum `due_date_shift \| split_announce \| owner_change \| risk_advisory` | Pre-approved template name. Free-form bodies are not allowed in v0.1. |
| `variables` | record `<string, string \| number>` | Template variable bindings. Schema is template-specific; the action validates them against the template's declared inputs. |

**Policy precondition**

`functions/policy_checks/allow.notifyCustomer(payload, customer, now)`:

- The current time, interpreted in the customer's local timezone (derived from `Customer.region`), falls within `09:00–18:00`. Architecture stub from `docs/architecture.md` §5.3.
- `template_id` is a known template name.
- `variables` provides every key the template declares.

**Audit event**

| Field | Value |
|---|---|
| `action` | `NotifyCustomer` |
| `target` | `customer_id` |
| `before` | `{}` (notifications have no prior state) |
| `after` | `{ channel, template_id, variables, dispatched_at }` |

## Action → exception routing

A quick cross-reference so the recommender (`logic/recommend_action`) knows which actions are eligible per exception type. The router can recommend more than one action per exception when more than one is plausible.

| `exception_type` | Eligible actions |
|---|---|
| `status_conflict` | `AssignOwner`, `EscalateToManager` |
| `due_date_risk` | `UpdateDueDate`, `NotifyCustomer`, `EscalateToManager` |
| `owner_mismatch` | `AssignOwner`, `EscalateToManager` |
| `quantity_drift` | `SplitOrder`, `UpdateDueDate`, `EscalateToManager` |

`EscalateToManager` is eligible for every exception by construction — it is the escape hatch when policy blocks the rest.
