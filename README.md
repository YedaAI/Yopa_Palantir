# Yopa: Governed Order Exception Agent on Palantir Foundry

[![CI](https://img.shields.io/github/actions/workflow/status/YedaAI/Yopa_Palantir/ci.yml?branch=main&label=CI)](https://github.com/YedaAI/Yopa_Palantir/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)
[![Node](https://img.shields.io/badge/node-22-green)](./.nvmrc)
[![Evals](https://img.shields.io/badge/policy%20regression-8%2F8-success)](./evals/policy_regression)
[![Built on Palantir Foundry](https://img.shields.io/badge/built%20on-Palantir%20Foundry-0066cc)](https://www.palantir.com/docs/foundry/aip/overview)

[Visit Yeda AI](https://www.yeda-ai.com) · [Contact us](https://www.yeda-ai.com/contact) · [Watch the short walkthrough video](./docs/media/yopa-walkthrough.webm) · [Build this on Foundry](./docs/build-on-foundry.md) · [Open-source scope](./docs/open-source-scope.md) · [5-minute demo script](./docs/demo-script.md)

**Yopa reconciles conflicting order systems, proposes a cited next action, and requires human approval before any writeback.**

![Yopa hero](./docs/media/yopa-hero.png)

Need the production version with tuned prompts, larger evals, tenant connectors, and deployment support? [Talk to Yeda](https://www.yeda-ai.com/contact).

## Why this repo matters

- It turns a 20–30 minute reconciliation task into a 60–90 second review flow.
- It shows a serious AI pattern: cited recommendations, typed actions, and explicit human approval.
- It maps one real use case cleanly across Palantir Foundry surfaces instead of stopping at a chat demo.
- It is the public, open-source slice of Yeda AI's Yopa agent, not a toy mockup.

## Who this is for

- Palantir Foundry teams looking for a concrete agent + Ontology pattern.
- Operations, distribution, logistics, procurement, and supply-chain leaders evaluating governed AI.
- Developers who want to see AIP Logic, Functions, OSDK, Workshop, and Automate working together.
- Prospective Yeda customers who want to understand how Yeda builds agents that touch systems of record.

## Product snapshots

Prefer a lighter-weight animated walkthrough first? [Open the walkthrough GIF](./docs/media/yopa-demo.gif).

**Queue overview**

![Yopa overview](./docs/media/yopa-overview.png)

**Exception detail with cited recommendation**

![Yopa detail](./docs/media/yopa-detail.png)

**Approval drawer before writeback**

![Yopa approval drawer](./docs/media/yopa-approval-drawer.png)

## What this is

This repo is the open-source slice of Yeda AI's **Yopa Order Exception Commander**, built on Palantir Foundry.

Two order systems disagree about the same order. An operations analyst would normally click between systems, ask the warehouse, email the account owner, and reconstruct what changed. Yopa collapses that into a unified exception view, a cited recommendation, and a governed approval path.

Full story: [`docs/use-case.md`](./docs/use-case.md).

## Quickstart

Get to the operator app in under 5 minutes from a clean clone.

```sh
# Prerequisites: Node 22 (see .nvmrc), pnpm 9
git clone https://github.com/YedaAI/Yopa_Palantir.git
cd Yopa_Palantir

# Install workspace deps
pnpm install

# Build the local OSDK fixture from the committed CSVs
pnpm --filter @yopa/app build-fixture

# Start the operator app
pnpm --filter @yopa/app dev
```

Open **http://localhost:5173/** and you should see the operator app with overview, inbox, detail, and audit-trail screens backed by the local fixture.

### Deterministic eval gate

```sh
pnpm --filter @yopa/evals eval:policy
```

This runs the 8 policy-regression cases without a model API key. It is the same deterministic smoke gate CI runs on every push.

### Full eval set

```sh
ANTHROPIC_API_KEY=... pnpm --filter @yopa/evals eval
```

This runs the 20 golden cases plus the 8 policy-regression cases.

### Runnable terminal example

```sh
pnpm --filter @yopa/examples 01-status-conflict
```

[`examples/01-status-conflict.ts`](./examples/01-status-conflict.ts) walks one exception through reconciliation, recommendation, and approval with no Foundry tenant required.

## How it maps to Palantir Foundry

```mermaid
flowchart LR
    A["orders_system_a.csv"] --> B["Pipeline Builder"]
    C["orders_system_b.csv"] --> B
    D["customers.csv"] --> B
    B --> E["Ontology: Customer / UnifiedOrder / OrderException / RecommendedResolution / ApprovalTask"]
    E --> F["AIP Chatbot Studio: Yopa experience"]
    F --> G["AIP Logic: recommend_action, summarize_exception, escalate_or_approve"]
    G --> H["Functions: reconciliation, policy_checks, writeback"]
    H --> E
    E --> I["Workshop / React operator app"]
    I --> J["Operator approval (ApprovalTask)"]
    J --> K["Automate: notifications & follow-ups"]
```

| Folder | Palantir product | Role |
|---|---|---|
| [`sample-data/`](./sample-data) | [Pipeline Builder](https://www.palantir.com/docs/foundry/pipeline-builder/overview) | Synthetic CSVs + a seeded generator |
| [`ontology/`](./ontology) | [Ontology](https://www.palantir.com/docs/foundry/ontology/overview) | Five objects + five actions + role permissions |
| [`functions/`](./functions) | [Functions](https://www.palantir.com/docs/foundry/functions/overview) | Deterministic matching, classification, policy, typed writeback |
| [`logic/`](./logic) | [AIP Logic](https://www.palantir.com/docs/foundry/logic) + [AIP Chatbot Studio](https://www.palantir.com/docs/foundry/chatbot-studio) | Three flows: summarize, recommend, route |
| [`app/`](./app) | [OSDK](https://www.palantir.com/docs/foundry/ontology-sdk/overview) + [Workshop](https://www.palantir.com/docs/foundry/workshop/overview) | React operator app over a fixture |
| [`automations/`](./automations) | [Automate](https://www.palantir.com/docs/foundry/automate/overview) | Post-approval trigger sketches |
| [`evals/`](./evals) | [AIP Evals](https://www.palantir.com/docs/foundry/aip-evals/overview) | Golden cases + policy regression + runner |

Deep dive: [`docs/architecture.md`](./docs/architecture.md).

## Why Yeda

[Yeda AI](https://www.yeda-ai.com) builds governed AI agents that touch real systems of record. This repo showcases the smallest end-to-end Yeda pattern in public:

- a specific business workflow instead of a generic assistant,
- a model layer separated from deterministic policy and writeback,
- a human-in-the-loop approval object that records every decision,
- and an eval harness that makes prompt and policy changes reviewable.

Yopa is one named agent in the Yeda lineup. Two adjacent expansion points are already visible here:

- **Yara** for reporting and narrative on the same operational data.
- **Yoca** for deeper policy-of-record review around the action layer.

## Build this for real

The architecture is intentionally the same between local and deployed; only the substrate changes. The lift-and-shift path is documented in [`docs/build-on-foundry.md`](./docs/build-on-foundry.md).

What is intentionally left out of this public repo is documented in [`docs/open-source-scope.md`](./docs/open-source-scope.md).

If you want the production version with tuned prompts, a larger eval set, real connectors, and tenant deployment support, [contact Yeda](https://www.yeda-ai.com/contact).

## Sources

- Palantir Foundry: [AIP](https://www.palantir.com/docs/foundry/aip/overview), [Logic](https://www.palantir.com/docs/foundry/logic), [Chatbot Studio](https://www.palantir.com/docs/foundry/chatbot-studio), [Functions](https://www.palantir.com/docs/foundry/functions/overview), [Workshop](https://www.palantir.com/docs/foundry/workshop/overview), [Automate](https://www.palantir.com/docs/foundry/automate/overview), [OSDK](https://www.palantir.com/docs/foundry/ontology-sdk/overview), [AIP Evals](https://www.palantir.com/docs/foundry/aip-evals/overview)

## License

[Apache-2.0](./LICENSE). Copyright [Yeda AI](https://www.yeda-ai.com) — see [`NOTICE`](./NOTICE).
