# 5-minute demo script

Live walkthrough of the Yopa Order Exception Commander against the local synthetic fixture. No Foundry tenant required.

## Prerequisites

- Node 22 (`.nvmrc`).
- `pnpm install` completed in the repo root.
- Optional: `pnpm --filter @yopa/sample-data generate` if the CSVs in `sample-data/` look stale.

## 0:00 — "What we are about to look at" (45 s)

Open `README.md` on screen. Read the one-line value prop aloud, then preview the journey:

> "Two order systems disagree about the same order. An analyst would normally spend twenty minutes reconciling. Yopa proposes a fix in seconds with citations, and we approve."

## 0:45 — Start the operator app (15 s)

```sh
pnpm --filter @yopa/app dev
```

Open `http://localhost:5173/`. The inbox loads with about 32 open exceptions across the four types.

## 1:00 — Inbox tour (30 s)

- Severity column: `high` rows are platinum-tier customers. `low` is standard tier.
- Type column: 5+ exceptions per `exception_type` (status_conflict, due_date_risk, owner_mismatch, quantity_drift).
- Click the top `status_conflict` row.

## 1:30 — Detail screen (1 min)

- Two side-by-side panels: **Source A** and **Source B**.
- The diverging field is highlighted in orange. Call it out: "Source A says `shipped`, source B still has it `in_fulfillment`. Both came from the same upstream PO; that's the customer crosswalk doing its job."
- Hover the source row labels to show that the OSDK fixture knows the underlying `order_id` of each side.

## 2:30 — Recommendation panel (1 min)

- Top recommendation: `AssignOwner`. Score 0.78.
- Open the **Payload** disclosure: `new_owner` is the customer's primary owner.
- Open **Citations**: every claim traces to a specific field on a specific source row. Read one aloud — "field `status`, source A, order id ORD-A-…". This is the architecture's no-unverified-claims invariant.
- Below the top: a second recommendation, `EscalateToManager`, lower score. The operator can choose this instead.

## 3:30 — Approve (45 s)

- Click **Review →** on the top recommendation.
- Drawer opens. Set reviewer to your handle. Optional one-line comment.
- Click **Approve & apply**.
- The card flips to show the decision badge with reviewer name.
- Note: the source rows' `owner` fields haven't changed (each system retains its own version) but the unified order's `owner` is now the new value when you navigate back.

## 4:15 — Audit trail (30 s)

- Click **Audit trail** in the header.
- Reverse-chronological list with our new approval at top. Three pre-seeded rows below it cover both `approved` and `rejected` decisions.
- Point out the rejected row's comment field — rejection always writes an `ApprovalTask` (architecture §6.1).

## 4:45 — Evals (15 s)

Tab to a terminal and run:

```sh
pnpm --filter @yopa/evals eval:policy
```

8 deterministic policy regression cases pass. This is the smoke gate CI runs on every push (`.github/workflows/ci.yml`).

## Close (off-clock)

> "Twenty golden cases ship in `evals/golden_cases/` for the model-driven path. The internal commercial repo carries 100+ cases plus a red-team suite. Same architecture, different scope — see `docs/build-on-foundry.md`."

## Timing notes

- The drawer's "Approve & apply" → audit-trail update is the moment that sells the architecture's HITL story. Pause briefly there.
- The conflict-highlighted source columns are the secondary visual; if the audience is operations-heavy, lean longer on those.
- The eval run is optional if the screen-share resolution can't show the terminal. Cite the CI badge in the README instead.
