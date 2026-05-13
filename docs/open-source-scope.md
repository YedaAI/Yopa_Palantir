# Open-source scope

This repository is the public, open-source slice of Yeda AI's **Yopa** order-exception agent.

It is meant to be:

- runnable locally with synthetic data,
- legible as a reference architecture for Palantir Foundry,
- safe to share publicly without leaking customer-specific implementation details.

## What ships here

The public repo includes:

- synthetic CSV fixtures in `sample-data/`,
- ontology specs in `ontology/`,
- deterministic matching, policy, and writeback helpers in `functions/`,
- model-facing flow specs and schemas in `logic/`,
- a local operator app in `app/`,
- eval cases and the local runner in `evals/`,
- architecture and deployment docs in `docs/`.

## What stays outside this repo

The following are intentionally not part of the open-source release:

- tuned production prompts and ranking heuristics,
- the full production policy library,
- tenant-specific connectors and ingest adapters,
- the production ontology with security markings and lifecycle rules,
- deployment, observability, and tenant-management scripts,
- customer data, secrets, or environment-specific configuration,
- larger internal eval suites and red-team coverage.

## Contribution boundary

Changes generally belong in this repo when they improve one of these:

- the local demo experience,
- the clarity of the public architecture,
- deterministic helpers and tests,
- public-safe eval coverage,
- documentation for running or understanding the demo.

Changes likely belong outside this repo when they add:

- real customer integrations,
- deployment automation,
- production-only prompt tuning,
- commercial policy content,
- tenant-specific security or operations workflows.

If you are unsure, open an issue first or contact Yeda through [yeda-ai.com/contact](https://www.yeda-ai.com/contact).
