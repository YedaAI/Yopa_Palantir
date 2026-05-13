# Automate trigger: `approval_followups`

Markdown sketch only. The trigger fires after an `ApprovalTask` row reaches `decision = approved` and notifies the customer's account owner so the human-in-the-loop closes with downstream visibility.

## Trigger

- **Source:** Ontology change event on `ApprovalTask`.
- **Filter:** `decision = "approved"` **and** `applied_action_id IS NOT NULL`. Tasks that reject and tasks whose action never reached the writeback path are excluded.
- **Cardinality:** one event per task. No fan-out beyond a single notification.

## Behavior

1. Resolve the `RecommendedResolution` from `ApprovalTask.resolution_id`.
2. Resolve the linked `Customer` via the recommendation's `OrderException` → `UnifiedOrder` → `Customer.id`.
3. Send a single notification to `Customer.primary_owner` over the same channel the customer was last notified on (channel preference is pulled from the most recent `NotifyCustomer` audit event for that customer; default `email` if none).
4. Include: action type, target order id, reviewer handle, and a deep link back to the audit row.

## Foundry mapping

| Stage | Foundry surface |
|---|---|
| Trigger | Automate's "object change" trigger on `ApprovalTask`. |
| Filter | Automate filter expression on the new row. |
| Action | Automate "send notification" or HTTP-out step to the org's messaging tool. |
| Throttling | One per task — Automate's "deduplicate by row id" guard handles re-fires. |

## Idempotency

The action records its own `notification_dispatched_at` field on the `ApprovalTask` audit event. Re-running the trigger for the same task id is a no-op.

## What this does not do

- Does **not** retry on customer-side delivery failure. Bounces and read-receipts are a v0.2 concern.
- Does **not** notify the customer themselves. That is `NotifyCustomer`, which has its own business-hours policy.
- Does **not** open new exceptions on rejection. Rejection is terminal for the resolution; a new resolution requires a new `recommend_action` run.
