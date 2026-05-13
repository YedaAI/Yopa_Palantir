# AGENTS.md — public contributor guide for AI coding agents

Start here if you are helping with code or docs in this repository.

## What this repo is

**Yopa** is Yeda AI's order-exception agent. It reconciles two order systems that disagree on the same order, drafts a cited next action, and requires human approval before any writeback.

Read these first:

- [`README.md`](./README.md) for the product story and quickstart.
- [`docs/use-case.md`](./docs/use-case.md) for the operator workflow.
- [`docs/architecture.md`](./docs/architecture.md) for the technical design.
- [`docs/open-source-scope.md`](./docs/open-source-scope.md) for what belongs in the public repo.

## Folder mapping

Each top-level folder maps to one Palantir surface. Keep concerns separated.

| Folder | Palantir surface | What lives there |
|---|---|---|
| `sample-data/` | Pipeline Builder | Synthetic CSVs + seeded generator |
| `ontology/` | Ontology | Object, action, and permission specs |
| `functions/` | Functions | Deterministic TypeScript only |
| `logic/` | AIP Logic | Model-facing specs, prompts, and schemas |
| `app/` | OSDK + Workshop | React operator app over a fixture |
| `automations/` | Automate | Markdown sketches of follow-up triggers |
| `evals/` | AIP Evals | Golden cases, policy regression, runner |

## Two rules that matter most

1. **Deterministic behavior lives in `functions/`. Model-driven behavior lives in `logic/`.**
2. **The model never writes directly.** All writeback goes through typed action wrappers and a human approval step.

If a change blurs those boundaries, it is probably in the wrong place.

## How to work safely

- Keep changes small and single-purpose.
- Add or update tests when behavior changes.
- Keep docs in sync when the public architecture changes.
- Do not add secrets, customer data, deployment scripts, or tenant-specific connectors.
- If a change feels production-only, check [`docs/open-source-scope.md`](./docs/open-source-scope.md) before implementing it here.

## What you can verify locally

| Check | Command |
|---|---|
| Typecheck all workspaces | `pnpm -r typecheck` |
| Lint all workspaces | `pnpm -r lint` |
| Functions unit tests | `pnpm --filter @yopa/functions test` |
| Logic tests | `pnpm --filter @yopa/logic test` |
| Policy regression evals | `pnpm --filter @yopa/evals eval:policy` |
| Operator app build | `pnpm --filter @yopa/app build` |
| Operator app dev server | `pnpm --filter @yopa/app dev` |

## When you need context

- Product framing: [`README.md`](./README.md) and [`docs/use-case.md`](./docs/use-case.md)
- Architecture and folder boundaries: [`docs/architecture.md`](./docs/architecture.md)
- Public-vs-commercial scope: [`docs/open-source-scope.md`](./docs/open-source-scope.md)
- Foundry deployment path: [`docs/build-on-foundry.md`](./docs/build-on-foundry.md)
