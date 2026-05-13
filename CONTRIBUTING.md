# Contributing

Yopa_Palantir is the open-source slice of Yeda AI's Yopa Order Exception Commander, built to run on Palantir Foundry. Before opening a PR, read [`docs/open-source-scope.md`](./docs/open-source-scope.md) so public-demo work stays separate from production-only material.

## Before you start

- Read `README.md` for the value proposition.
- Read `docs/architecture.md` for folder boundaries.
- Read `docs/open-source-scope.md` for the public-vs-commercial line.

## Development setup

Requirements:

- Node 22 (see `.nvmrc`)
- pnpm 9 (`corepack enable && corepack prepare pnpm@9.15.0 --activate` if you don't already have it)

```sh
git clone https://github.com/yedaai/Yopa_Palantir.git
cd Yopa_Palantir
pnpm install
pnpm -r typecheck
pnpm -r lint
```

Run the deterministic eval smoke gate with:

```sh
pnpm --filter @yopa/evals eval:policy
```

## Style rules

- TypeScript strict mode, no `any`, no `console.log` outside `evals/runner.ts`. Enforced by `eslint.config.js`.
- Code comments should explain *why* when the logic is not obvious from the code itself.
- Re-read your diff before pushing and remove dead branches, stale comments, and half-finished paths.
- Named exports only outside `app/` (default exports are allowed in `app/` route components where the framework requires them).
- Absolute dates in commit messages and docs (e.g. `2026-05-11`, not "Thursday").

## Pull requests

- One concept per PR; resist piling fixes.
- CI must be green: lint + typecheck + functions tests + eval smoke.
- Explain what changed, how you verified it, and any public-scope tradeoffs.

## Commercial parallel

If your change feels production-grade — tuned prompts, a real policy library, a deployment script, or a tenant-specific connector — it may belong outside this repo. Open an issue and we will route it.
