# Build this on Foundry

The repo runs locally against a synthetic OSDK fixture so you can see the architecture without a tenant. This doc is the lift-and-shift path: how to turn the same code into a deployed Foundry-backed agent.

The architecture is identical between local and deployed — only the substrate changes. That's the point of the layer split documented in `docs/architecture.md` §3.

## Prerequisites

- A Foundry tenant with **AIP**, **Ontology Manager**, **Pipeline Builder**, **Functions**, **AIP Logic**, **AIP Chatbot Studio**, **Workshop**, **Automate**, and **OSDK** enabled.
- The right to provision new ontology objects and actions in that tenant.
- A user account with both `analyst` and `manager` roles (or test users for each).

If your tenant doesn't have one of those surfaces enabled, the equivalent component will need to live elsewhere. Reach out at [www.yeda-ai.com/contact](https://www.yeda-ai.com/contact) — the commercial Yeda engagement is exactly this kind of bridge work.

## Lift-and-shift checklist

### 1. Replace CSVs with Pipeline Builder ingests

- `sample-data/customers.csv` → ingest from your customer master.
- `sample-data/orders_system_a.csv` → ingest from the first order system.
- `sample-data/orders_system_b.csv` → ingest from the second.

Map columns to the ontology field names documented in `ontology/objects.md`. The names are deliberately close to canonical so most ingests are a 1:1 rename.

### 2. Provision the Ontology

Author the five objects from `ontology/objects.md` and the five actions from `ontology/actions.md` in Ontology Manager. Match the field types and link cardinalities exactly — the generated OSDK will lean on them.

Apply the role split from `ontology/permissions.md`:

- `analyst` group → `AssignOwner`, `UpdateDueDate`, `NotifyCustomer`.
- `manager` group → all five plus rejection override.

### 3. Deploy Functions

`functions/` is structured to deploy as-is:

- `functions/reconciliation/match.ts` and `functions/reconciliation/classify.ts` become deterministic functions invoked from AIP Logic.
- `functions/policy_checks/allow.ts` becomes the policy-gate layer in front of every writeback action.
- `functions/writeback/typed-actions.ts` becomes the action-invocation wrapper inside Workshop.

The functions are pure and unit-tested (`pnpm --filter @yopa/functions test`), so the deployed behavior matches the local behavior bit for bit.

### 4. Wire AIP Logic flows

Each `logic/<flow>/` folder ships three artefacts (spec + prompt + schema). Reproduce them in AIP Logic:

- `logic/summarize_exception/` — straight port.
- `logic/recommend_action/` — orchestrator + three worker prompts in `logic/recommend_action/workers/`.
- `logic/escalate_or_approve/` — routing flow.

Bind each flow's allowed function calls to the deployed Functions from step 3. Validate model output against the published `schema.ts` on every call — that retry-with-error path is the architecture's first guardrail.

### 5. Generate the OSDK and rebuild the operator app

- Run the OSDK generator against your tenant.
- Replace `app/src/osdk/client.ts` with the generated client. The screens (`app/src/routes/*` and `app/src/components/*`) consume the named query methods on `osdk` — keep the method names the same or refactor screens in one pass.
- Replace `app/src/osdk/fixture.gen.ts` consumers with OSDK reads.

### 6. Schedule Automate triggers

- `automations/approval_followups/spec.md` → Automate trigger on `ApprovalTask.decision = approved`.
- `automations/overdue_alerts/spec.md` → Automate scheduled scan on `OrderException`.

Both specs already describe the trigger source, filter, action, and idempotency marker. Implement the action steps as Automate steps + Foundry HTTP-out where notifications leave the tenant.

### 7. Wire evals into your tenant CI

`evals/runner.ts --policy-only` already runs the deterministic regression set without an API key. For the model-driven golden cases, point the runner at your tenant's AIP Logic endpoint (or a model API key) and run them on PR.

The public repo ships 20 golden cases. The commercial Yeda engagement ships 100+ plus red-team scenarios — that scale is a maintained boundary, not a missing feature (see `docs/open-source-scope.md`).

## Things you will not get from this repo

- Tuned prompts. The prompt skeletons in `logic/<flow>/prompt.md` are honest skeletons. Production tuning is a commercial-repo concern.
- A full policy library. The two stubs in `functions/policy_checks/allow.ts` exist to demonstrate the typed `PolicyResult` shape; your tenant needs the rest.
- Tenant-specific connectors. CSV ingest is local-only. Real connectors are deployment work.
- Sales-grade observability. The audit trail is queryable but not dashboarded.

If any of those gaps are blocking, that's the commercial side of the conversation — [www.yeda-ai.com/contact](https://www.yeda-ai.com/contact).
