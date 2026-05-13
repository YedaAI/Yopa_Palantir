# Use case: order exception triage

A regional distributor runs two order systems that disagree.

The transactional system says an order is `in_fulfillment` with a due date next week. The office-goods system says the same order is `cancelled` and assigned to a different owner. Today, an operations analyst spends 20–30 minutes per case clicking between systems, asking the warehouse, and emailing the account owner.

## What Yopa collapses the work into

1. **Classify the exception** — `status_conflict`, `due_date_risk`, `owner_mismatch`, or `quantity_drift`.
2. **Pull the relevant records** from both source systems and the customer crosswalk.
3. **Compare 2–3 safe resolutions** — reassign owner, shift due date, notify customer, split the order, or escalate to a manager.
4. **Surface the top recommendation with citations** — every claim in the rationale traces back to a specific field on a specific source row. No "the inputs say…" generalities.
5. **Require an operator to approve** before any writeback. A rejected recommendation still writes an `ApprovalTask`, so the audit trail records the decision, not the omission.
6. **Trigger a downstream notification or follow-up** after approval (Automate sketches in `automations/`).

## Net result

| Before | After |
|---|---|
| 20–30 min per case clicking between two systems. | 60–90 s to scan a unified view, read a cited recommendation, and approve. |
| Owner drift, missed SLAs, partial cancellations resolved by tribal knowledge. | Every action records who decided, why, and what changed. |
| Audit reconstruction is a spreadsheet of screenshots. | Audit trail is a queryable ontology object (`ApprovalTask`). |
| The operator types every action by hand. | The operator approves a typed action; the agent never writes back without that approval. |

## What the operator is *not* asked to do

- Re-derive the same evidence the agent already extracted. The recommendation surfaces both source rows side-by-side.
- Trust the agent on outcomes it cannot justify. `missing_evidence: true` is rendered prominently when a worker failed.
- Approve actions that violate policy. Policy guards in `functions/policy_checks/` block the recommendation before it reaches the drawer.

## How this maps to Palantir surfaces

| Step | Foundry product |
|---|---|
| Ingest two CSVs + customer crosswalk | Pipeline Builder |
| Five core objects + five actions | Ontology |
| Deterministic matching, classification, policy | Functions |
| Three model flows (summarize, recommend, route) | AIP Logic + AIP Chatbot Studio |
| Five-screen operator app | OSDK + React + Workshop |
| Post-approval follow-ups | Automate |
| Regression on prompts and policies | AIP Evals |

The architecture diagram in `docs/architecture.md` §2 shows how these compose.

## Who this is for

- **Operations and supply-chain engineers** evaluating agentic platforms.
- **Palantir Foundry customers** looking for a concrete agent + Ontology pattern.
- **Prospective Yeda customers** in distribution, logistics, procurement, and order ops.
- **Developers** learning how to wire AIP Logic, Functions, OSDK, and Workshop together.
