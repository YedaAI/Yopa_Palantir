# Automate trigger: `overdue_alerts`

Markdown sketch only. The trigger fires when an `OrderException` has been open for more than 48 hours without a corresponding `ApprovalTask`, and escalates it to a manager so nothing rots in the analyst queue silently.

## Trigger

- **Source:** Scheduled scan on `OrderException`, every 6 hours.
- **Filter:**
  - `state = "open"`,
  - `opened_at <= now - 48h`,
  - `RecommendedResolution[].ApprovalTask` count = 0 (no resolution on this exception has been decided).
- **Cardinality:** one event per matching exception per fire window. Subsequent fires for the same exception are suppressed for 24h via the `last_alerted_at` marker (see Idempotency).

## Behavior

1. Mark the `OrderException.state = "in_review"` with `escalation_reason = "overdue_unresolved"`.
2. Invoke the `EscalateToManager` ontology action with:
   - `exception_id` = the overdue exception's id,
   - `justification` = "Open >48h with no approval recorded.",
   - `recommended_manager` = `Customer.primary_owner`'s manager, if a manager-reporting tree exists in the tenant; otherwise omitted.
3. The escalation writes an `ApprovalTask` referencing a system-synthesized recommendation. Its `reviewer` is `automate:overdue-alerts` so the audit trail makes the source obvious.
4. Stamp `OrderException.last_alerted_at = now` to suppress re-fires for the next 24h.

## Foundry mapping

| Stage | Foundry surface |
|---|---|
| Trigger | Automate scheduled (cron) trigger every 6h. |
| Filter | Ontology query for matching `OrderException` rows. |
| Action | Sequenced Automate steps: state update → `EscalateToManager` invocation → marker write. |
| Suppression | The `last_alerted_at` field gates the next scan. |

## Idempotency

The `last_alerted_at` marker prevents repeat escalations within 24h even if the trigger fires twice (cron jitter, manual re-run). Re-clearing the marker (e.g. manager manually re-opens the exception) resets the suppression.

## What this does not do

- Does **not** auto-approve any action. The HITL gate is non-negotiable per `docs/architecture.md` §10.
- Does **not** dial out to customers. Customer notification is `NotifyCustomer`, gated by its own business-hours policy.
- Does **not** assume a manager-reporting tree. `recommended_manager` is optional and stays blank for tenants without one — the manager queue is then unfiltered.
