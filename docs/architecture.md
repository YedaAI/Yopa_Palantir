# Yopa Architecture and Design

Status: draft for v0.1
Updated: 2026-05-11
Companion documents: `build-plan.md` (what to build), `public-repo-plan.md` (what ships publicly)

This document is the architectural source of truth for the Yopa Order Exception Commander showcase. The plan docs cover *what* gets built and *in what order*; this one covers *how the parts fit together* and *why the design is shaped this way*. When a plan doc and this doc disagree on shape, this doc is wrong and should be updated.

## TL;DR

**What.** Yopa is a governed AI agent for reconciling conflicting order systems. It classifies the exception, drafts the safest next action with citations, and writes back through Palantir's Ontology — only after a human operator approves.

**Who.** Ops analysts triaging exceptions between two systems of record (e.g. a transactional order system and a fulfillment system) that disagree about the same order.

**Why an agent, not a dashboard.** A side-by-side view shows two rows that disagree. The agent does the prep work the analyst was about to do anyway: classify the conflict type, pull customer history and SLA policy in parallel, compare 2–3 safe resolutions, flag risks, and surface citations. The human still makes the call.

**Non-negotiables.** Every writeback routes through `ApprovalTask`. Every recommendation cites its evidence. LLMs only draft; only typed ontology actions (after approval) write. Every rejection is recorded.

**v0.1 shape.** Local synthetic CSVs → 5 ontology objects → 1 recommendation flow → React inbox + approval drawer → Automate follow-up sketch → 20 golden cases. The architecture is identical to a real Foundry deployment; only the substrate changes.

### Yopa at a glance — one exception's lifecycle

```mermaid
flowchart LR
    SRC["Two systems<br/>of record disagree"] --> EX["New OrderException<br/>(opened in inbox)"]
    EX --> CLS["Yopa<br/>classify + investigate<br/>in parallel"]
    CLS --> REC["Recommendation<br/>+ citations + risks<br/>+ 2 alternates"]
    REC --> DEC{"Operator<br/>approves?"}
    DEC -->|Yes| ACT["Ontology action<br/>(typed, gated)<br/>+ audit row"]
    DEC -->|No| REJ["Rejection<br/>+ comment<br/>+ audit row"]
    ACT --> AUTO["Automate<br/>downstream notify"]
```

This loop is what every other section in this doc fleshes out. Section 2 zooms out to the full component topology; sections 3–5 explain why the loop is split into the layers it is; section 6 covers the audit invariants that keep it safe.

## 1. Purpose and scope

Yopa is an operations agent that reconciles conflicting order systems, recommends a safe next action, and writes back through Palantir's Ontology only after a human approves. The architecture must support five non-negotiables:

1. **Two sources of truth, one unified view.** Source-of-record systems disagree; the agent must compare them without overwriting either.
2. **Reasoning plus action, not chat.** The agent recommends *and* (after approval) acts on records.
3. **Every action is governed.** No writeback without an approval, no approval without an audit row, no recommendation without citations.
4. **Deterministic where it can be, LLM where it must be.** Matching, scoring, policy checks, and writeback are deterministic functions; only summarization, classification, and plan drafting are model-driven.
5. **Evaluable.** Any change to a prompt, function, or policy can be regression-tested against a fixed set of golden cases.

In scope for v0.1: local synthetic CSVs, the five core ontology objects, one reconciliation function, one AIP Logic recommendation flow, a minimal React inbox + approval app, one Automate trigger, and 20 golden cases.

Out of scope for v0.1 is listed in section 10.

## 2. System context

```mermaid
flowchart LR
    OPS["Ops analyst"] -->|opens inbox, approves| APP["Workshop / React app"]
    MGR["Manager"] -->|reviews escalations| APP
    CSV1["orders_system_a.csv"] --> PB["Pipeline Builder"]
    CSV2["orders_system_b.csv"] --> PB
    CSV3["customers.csv"] --> PB
    PB --> ONT["Ontology"]
    APP <--> ONT
    APP <--> CHAT["AIP Chatbot Studio (Yopa)"]
    CHAT <--> LOGIC["AIP Logic flows"]
    LOGIC <--> FN["Functions"]
    FN --> ONT
    ONT --> AUTO["Automate"]
    AUTO -->|email, ticket, notif| EXT["External recipients"]
```

Actors:

- **Operations analyst** — primary user. Triages exceptions, reads recommendations, approves or rejects, occasionally writes free-form context.
- **Manager** — secondary user. Handles escalations and reviews high-blast-radius actions (large quantity changes, customer-visible communication).
- **System administrator** — out-of-band. Manages ontology permissions, eval gating, and Automate schedules. Not modeled in v0.1.

External systems (read-only in v0.1):

- Two order systems-of-record, represented as CSVs in v0.1. In a real deployment these become Pipeline Builder ingests against live connectors.
- A customer master, represented as `consolidated_customers.csv`.

The agent never touches the source systems directly. All writeback lands in the Ontology; downstream propagation to source systems is a deployment concern, not a v0.1 concern.

## 3. Component architecture

Each folder in the repo maps to one Palantir product surface. The mapping is the architectural backbone — components do not bleed across folders.

| Layer | Folder | Palantir surface | Responsibility |
|---|---|---|---|
| Ingest | `sample-data/` + Pipeline Builder | Pipeline Builder | Normalize source CSVs into ontology-shaped rows. Local-only in v0.1. |
| Data model | `ontology/` | Ontology | Define `Customer`, `UnifiedOrder`, `OrderException`, `RecommendedResolution`, `ApprovalTask` and their actions. Markdown specs in v0.1. |
| Deterministic logic | `functions/` | Functions | Matching, scoring, due-date math, policy checks, typed writeback wrappers. No LLM calls. |
| LLM logic | `logic/` | AIP Logic | `recommend_action`, `summarize_exception`, `escalate_or_approve`. Prompt + schema + spec per flow. |
| Conversational surface | (not a folder) | AIP Chatbot Studio | The Yopa persona; mounts the AIP Logic flows behind a chat experience. |
| Operator app | `app/` | OSDK + React + Workshop | Inbox, detail, recommendation panel, approval drawer, audit trail. |
| Post-action triggers | `automations/` | Automate | Overdue alerts, approval follow-ups. Markdown sketches in v0.1. |
| Evaluation | `evals/` | AIP Evals | 20 golden cases, policy regression set, plain-text runner. |

### Why the split between `functions/` and `logic/`

Anything that has a single correct answer goes in `functions/`. If two engineers run the same input through it, they must get bit-identical output. This is where matching keys, due-date arithmetic, quantity reconciliation, and policy gate-checks live.

Anything where the answer is a judgment call — "which of these three resolutions is safest given the customer's history?" — goes in `logic/`. Each `logic/` flow has three artifacts: a spec (what it does, what it's allowed to call), a prompt skeleton (the structured prompt template with slots), and an output schema (the typed shape the caller can depend on). LLM flows in `logic/` are only allowed to call functions in `functions/`; they never write to the ontology directly.

This split is what makes the eval harness possible: deterministic pieces are unit-tested, model-driven pieces are scored against golden cases, and the contract between them is the function signature.

## 4. Data architecture

### 4.1 Object model

```mermaid
classDiagram
    class Customer {
      +id
      +name
      +tier
      +crosswalk_ids
    }
    class UnifiedOrder {
      +id
      +customer_id
      +status
      +due_date
      +owner
      +source_a_ref
      +source_b_ref
    }
    class OrderException {
      +id
      +unified_order_id
      +exception_type
      +severity
      +opened_at
      +state
    }
    class RecommendedResolution {
      +id
      +exception_id
      +action_type
      +rationale
      +citations
      +risk_notes
      +score
    }
    class ApprovalTask {
      +id
      +resolution_id
      +reviewer
      +decision
      +decided_at
      +comment
    }
    Customer "1" --> "*" UnifiedOrder
    UnifiedOrder "1" --> "*" OrderException
    OrderException "1" --> "*" RecommendedResolution
    RecommendedResolution "1" --> "0..1" ApprovalTask
```

`UnifiedOrder` is the reconciled view; `source_a_ref` and `source_b_ref` keep pointers back to the originating system rows so the analyst can drill down. Conflicts between the two sources are not resolved at ingest — they materialize as `OrderException` rows the agent then handles.

`exception_type` enumerates `status_conflict`, `due_date_risk`, `owner_mismatch`, `quantity_drift`. The router agent (section 5.2) classifies into one of these.

`RecommendedResolution.action_type` mirrors the ontology actions: `AssignOwner`, `UpdateDueDate`, `SplitOrder`, `EscalateToManager`, `NotifyCustomer`. Multiple resolutions can be attached to one exception; the evaluator picks the top one but the others remain visible to the operator.

`ApprovalTask` is the audit row. It exists for every applied action. A rejected recommendation still produces an `ApprovalTask` with `decision = rejected` — there is no "silently dropped" state.

### 4.2 Action shape

Ontology actions are the only path to writeback. Each action:

- accepts a typed payload (no free-form fields the model can populate),
- runs deterministic policy checks from `functions/policy_checks/` first,
- requires a referenced `ApprovalTask` with `decision = approved`,
- emits an audit event the operator app surfaces in the audit-trail screen.

LLM output never names an action directly. AIP Logic returns a `RecommendedResolution` with `action_type` and a typed `payload`; the operator app constructs the action call from that, after approval, through OSDK. This keeps the model's surface area to "describe what should happen" and never "execute it."

### 4.3 Permissions

`ontology/permissions.md` documents two roles for v0.1:

- **analyst** — can open exceptions, view recommendations, approve `AssignOwner`, `UpdateDueDate`, and `NotifyCustomer`.
- **manager** — superset; additionally approves `SplitOrder` and `EscalateToManager`, and can override rejections.

Role enforcement is at the ontology layer, not the app layer; the app reads role and disables controls accordingly but is not the source of truth.

## 5. Agent architecture

### 5.1 Pattern inventory

Yopa composes a set of established agent patterns. Each pattern maps to a concrete piece of the system:

| Pattern | Where it lives | Why |
|---|---|---|
| Routing | `logic/summarize_exception` then a classifier step | Pick the right specialist worker per exception type. |
| Parallelization | Orchestrator fans out to workers | Source-A lookup, Source-B lookup, customer history, and SLA policy run concurrently. |
| Orchestrator-workers | `logic/recommend_action` is the orchestrator | Lead delegates to order investigator, fulfillment planner, customer-risk reviewer. |
| Evaluator-optimizer | Final stage of `recommend_action` | Score 2-3 plans; return the top one plus alternatives. |
| Human-in-the-loop | Approval drawer + `ApprovalTask` | No writeback without `decision = approved`. |
| Structured output | Output schema per `logic/` flow | Every recommendation is a typed `RecommendedResolution`. |
| Guardrails | `functions/policy_checks/` | Block unsupported actions before they reach the approval queue. |
| Eval harness | `evals/runner.ts` | Regression-test every prompt and function change. |

### 5.2 Control flow

```mermaid
sequenceDiagram
    participant U as Operator
    participant App as Inbox app
    participant Ch as Chatbot Studio (Yopa)
    participant Or as Orchestrator (recommend_action)
    participant W1 as Worker: order investigator
    participant W2 as Worker: fulfillment planner
    participant W3 as Worker: customer-risk reviewer
    participant Fn as Functions
    participant Ev as Evaluator
    participant On as Ontology

    U->>App: Open exception
    App->>Ch: Request recommendation
    Ch->>Or: Dispatch with exception_id
    Or->>Fn: Classify exception_type (router)
    par Parallel investigation
        Or->>W1: Inspect source A vs source B
        Or->>W2: Compute due-date impact
        Or->>W3: Customer tier and history
    end
    W1->>Fn: reconciliation.match()
    W2->>Fn: due_date_math.shift()
    W3->>Fn: customer.tier_lookup()
    W1-->>Or: findings + citations
    W2-->>Or: findings + citations
    W3-->>Or: findings + citations
    Or->>Ev: Score 2-3 candidate plans
    Ev-->>Or: Ranked plans
    Or->>Fn: policy_checks.allow()
    Or-->>App: RecommendedResolution[] (top + alts)
    App->>U: Show recommendation + risks
    U->>App: Approve
    App->>On: ApprovalTask{approved} + invoke action
    On->>On: Apply action, write audit row
    On-->>App: Confirmation
```

A few invariants this sequence enforces:

- Workers never touch the ontology directly; only the operator-triggered action does.
- The evaluator runs *after* policy checks, so disallowed plans are eliminated before ranking, not ranked-then-discarded. This avoids the "best plan was the illegal one" failure mode.
- Citations flow from workers all the way to the UI. The operator sees which source row each claim came from.

### 5.3 Guardrail layering

Three layers, in this order:

1. **Schema guardrail** — AIP Logic outputs are rejected if they don't match the `RecommendedResolution` schema. Cheap, runs on every model call.
2. **Policy guardrail** — `functions/policy_checks/` evaluates the typed payload against rules (e.g. `SplitOrder` blocked for orders under quantity threshold; `NotifyCustomer` blocked outside business hours). Deterministic; identical input gives identical decision.
3. **Approval guardrail** — the operator. Backed by `ApprovalTask` writeback. The only layer that can apply judgment the other two can't encode.

A plan must pass all three to result in a writeback.

## 6. Governance and trust model

### 6.1 Audit invariants

- **Every action has a row.** Writeback without an `ApprovalTask` is impossible by construction; the action signature requires the task id.
- **Every recommendation has citations.** Workers return `(claim, source_ref)` pairs; the orchestrator threads them into the `RecommendedResolution`. An unverified claim cannot be promoted to a recommendation field.
- **Every rejection is recorded.** Rejecting in the approval drawer still writes an `ApprovalTask`. The audit trail shows what the agent suggested, what the operator chose, and the reason.

### 6.2 Failure handling

- **LLM produces invalid schema** → AIP Logic retries with the schema validation error appended; if the retry fails, surface "no recommendation available" to the operator. Never fall back to free-form text.
- **Function raises** → orchestrator marks that worker's findings as missing and proceeds with degraded confidence; the recommendation includes a "missing evidence" flag the UI renders prominently.
- **Policy guardrail rejects all candidates** → the agent escalates via `EscalateToManager` rather than presenting nothing.
- **Approval times out** (Automate trigger) → overdue alert fires; the exception stays open. The agent does not auto-approve, ever.

### 6.3 What is not governed

Read-only operations — opening an exception, viewing recommendations, asking Yopa to re-summarize — are not gated. They produce no audit rows. This is deliberate; gating reads would flood the audit log and obscure the actions that matter.

## 7. Evaluation architecture

```mermaid
flowchart LR
    GC["evals/golden_cases/*.json"] --> R["runner.ts"]
    PR["evals/policy_regression/*.json"] --> R
    R --> FN2["Functions (same as prod)"]
    R --> LG["Logic flows (same as prod)"]
    LG --> FN2
    R --> OUT["pass/fail report"]
```

Eval design rules:

- **No hidden state.** The runner constructs inputs from JSON and calls the same functions and logic flows the operator app uses. No mocks beyond the source-system layer.
- **Golden cases are paired with rationales.** Each case has the expected `action_type` *and* a one-line note explaining why, so a regression that flips the answer is interpretable.
- **Policy regression is a hard gate.** Golden cases can drift (LLM updates change rankings); policy regression cases cannot. A failure there blocks merge.
- **The runner prints diffs, not just pass/fail.** When a recommendation changes, the diff between previous and current `RecommendedResolution` is shown.

The public repo ships 20 golden cases; the commercial repo holds a larger set (100+) plus red-team prompts.

## 8. Deployment topology

### 8.1 Local development (v0.1 default)

- Three CSVs read from `sample-data/`. The local-dev loader can be pointed at alternative CSVs outside the repo via environment variable; those paths stay local-only and gitignored.
- Functions run as TypeScript modules; the eval runner imports them directly.
- AIP Logic flows are represented as spec + prompt + schema in `logic/`. Local execution is **live** via `logic/run-flow.ts`: the shim reads the flow's `prompt.md`, substitutes `{{slot}}` values, calls the Anthropic Messages API, parses the JSON response, validates against `schema.ts`, and retries once with the validation error appended on failure (this is the §6.2 retry path). The shim is for local dev only and is not the production execution path — a deployed Foundry tenant runs the same prompts inside AIP Logic with the tenant's own observability, throttling, and credential management.
- The React app runs against a generated OSDK pointed at a local fixture, not a real Foundry tenant. The local fixture is built from `app/scripts/build-fixture.ts`, and the app can regenerate model-driven recommendations through the app-side CLI bridge and Vite proxy.

### 8.2 Foundry deployment (commercial path)

- CSVs replaced by Pipeline Builder ingests against real connectors.
- `functions/` deployed as Functions; `logic/` deployed as AIP Logic flows.
- The React app uses the real generated OSDK against the tenant.
- Automate triggers are scheduled in Foundry rather than sketched as markdown.

The architecture is identical between the two; only the substrate changes. This is the point of the layer split.

## 9. Public vs commercial split

The architecture in this repo is intentionally a strict subset of the production architecture. The boundary, as designed:

| In public repo | Kept commercial |
|---|---|
| Five core ontology objects with markdown specs | Production ontology with link types, security markings, lifecycle rules |
| One reconciliation function | Full reconciliation + scoring library |
| Prompt skeletons | Tuned prompts and ranking heuristics |
| Two policy stubs | Full policy library |
| 20 golden cases | 100+ cases plus red-team |
| Markdown sketches of Automate triggers | Deployed automations and observability |
| Synthetic CSVs | Customer connectors |

This is enforced by review: before adding content here, check `public-repo-plan.md` "What stays commercial."

## 10. Non-goals for v0.1

Explicitly out of scope; do not architect for these yet:

- Multi-tenancy or multi-customer isolation beyond what the Ontology provides natively.
- Real-time streaming ingest. v0.1 is batch (CSV) only.
- Source-system writeback. All writes land in the Ontology; pushing back to source systems is a deployment-time integration.
- Cross-language clients. TypeScript OSDK only.
- Fine-tuning. Yopa uses base models with structured prompts and external evaluation.
- Auto-approval, even for low-risk actions. The HITL gate is non-negotiable for the showcase.
- A second agent. Yopa is the only agent in v0.1; `Yara` and `Yoca` are downstream expansion points referenced in marketing only.

## 11. Open decisions

Tracked here so they don't get rediscovered later. Each is non-blocking for v0.1.

- **Model selection per flow.** v0.1 defaults to `claude-sonnet-4-6` for all three flows; `logic/run-flow.ts` exposes a `model` parameter for overrides. Splitting (cheaper Haiku for summarization, more capable Opus for ranking) is a v0.2 optimization that lands when we have eval data on which split actually moves the needle.
- **How citations render in the UI.** The data model carries them; the design of the recommendation panel's "evidence" section is deferred to the app build step.
- **Where the evaluator runs.** Currently inside `recommend_action` as a final step. If evaluator-optimizer ends up wanting its own prompt template, it may move to its own `logic/` flow.
- **Whether policy checks can be authored by non-engineers.** v0.1 ships them as code in `functions/policy_checks/`. A DSL or declarative policy format is a commercial-repo concern.
