# Ontology permissions

Role-to-action matrix for v0.1. Authoritative split is in `docs/architecture.md` §4.3; this file is the operational form of it.

Role enforcement is at the **ontology layer**, not the app layer. The React operator app reads role and disables controls accordingly, but a request that reaches the ontology with the wrong role is still rejected — the UI is for ergonomics, not security.

## Roles

- **`analyst`** — primary operator. Triages exceptions, reads recommendations, approves the lower-blast-radius actions.
- **`manager`** — superset of analyst. Approves split / escalate, and is the only role that can override a prior rejection (re-opening a closed exception with a new resolution).

A future v0.2 may introduce `admin` for ontology-config edits and Automate-schedule changes; explicitly out of scope for v0.1 per `docs/architecture.md` §10.

## Action matrix

Every action in `ontology/actions.md` is assigned to exactly one minimum role. The minimum role can approve; the higher role inherits.

| Action | Minimum approver | Rationale |
|---|---|---|
| `AssignOwner` | `analyst` | Low blast radius — reassigning an owner does not change customer-visible state. |
| `UpdateDueDate` | `analyst` | Customer-visible but reversible. Operators handle these dozens of times per day. |
| `NotifyCustomer` | `analyst` | Approved templates only (see `ontology/actions.md` `NotifyCustomer` policy precondition); the template gate is what keeps this analyst-scoped. |
| `SplitOrder` | `manager` | Multi-record fanout, irreversible without a follow-up merge. Manager scrutiny required. |
| `EscalateToManager` | `manager` | The recipient is a manager by definition; making them the approver is the cleanest path to ownership transfer. The analyst initiates by routing a recommendation here; the receiving manager approves and the exception state moves to `in_review` on the manager queue. |

No orphans: every action in `ontology/actions.md` appears exactly once above.

## Override rules

- **Reject → reopen.** A `RecommendedResolution` with an `ApprovalTask` of `decision = rejected` is terminal *for that resolution*. The exception remains open, and the agent may produce new resolutions on a subsequent re-run.
- **Manager override.** A `manager` may approve a fresh resolution on an exception that previously had an analyst rejection. The new `ApprovalTask` references the new resolution; the prior task stays in the audit trail. No retroactive flip — past tasks are immutable.
- **No self-approval.** The `reviewer` on an `ApprovalTask` must differ from the `requested_by` field on the action invocation when `action_type ∈ { SplitOrder, EscalateToManager }`. The two analyst-tier actions (`AssignOwner`, `UpdateDueDate`, `NotifyCustomer`) allow self-approval because they are reversible and high-volume.

## Read scope

Per `docs/architecture.md` §6.3, read-only operations are not gated:

- Opening an exception, viewing recommendations, browsing the audit trail, asking Yopa to re-summarize — none require role-checks and none emit audit rows.
- The role check kicks in at the **approval drawer submit** and at the **ontology action invocation**, not earlier in the flow.

## Mapping to Foundry

In a Foundry tenant, these roles map to Ontology Manager principals via group membership:

- `analyst` ↔ `yopa-analysts` group.
- `manager` ↔ `yopa-managers` group.

The group definitions and any tenant-specific overlays (e.g. region-scoped sub-groups) are a commercial-only concern, not a public-repo concern. See `docs/open-source-scope.md`.
