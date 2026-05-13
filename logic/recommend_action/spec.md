# `recommend_action` — spec

The central agent flow: takes one `OrderException` + `UnifiedOrderCandidate` and returns a ranked list of `RecommendedResolution[]`. Implements the **orchestrator-workers** pattern from `docs/architecture.md` §5.1.

## Inputs

| Name | Source | Notes |
|---|---|---|
| `exception` | `OrderException` row | Drives router/classifier in §5.2. |
| `candidate` | `UnifiedOrderCandidate` | Both source rows. |
| `customer` | `Customer` row | Tier, region, primary_owner. |
| `policy_results` | Map<`action_type`, `PolicyResult`> | Result of running every eligible action's `policy_check` *before* the workers run, so the evaluator never ranks an illegal plan. |

## Output

Conforms to `schema.ts` (`RecommendActionOutput`):

- `exception_id`
- `recommendations`: 1..5 `RecommendedResolution` rows, each with a typed `payload` matching the named `action_type`
- `missing_evidence: boolean` — true if any worker failed and the orchestrator proceeded with degraded confidence

## Orchestrator behavior

1. **Pre-flight policy fan-out.** Caller runs `functions/policy_checks/allow.*` for every eligible action (see `ontology/actions.md` routing table) and passes the result in. The orchestrator skips workers whose action is policy-blocked.
2. **Worker fan-out.** Three workers run in parallel against `functions/`:
   - `workers/order_investigator.md` — calls `reconciliation.match` and `reconciliation.classify` to verify the disagreement is real.
   - `workers/fulfillment_planner.md` — computes due-date math and split feasibility.
   - `workers/customer_risk_reviewer.md` — pulls customer tier and recent history.
3. **Drafting.** The orchestrator drafts 2–3 candidate `RecommendedResolution` rows, each with its required `citations` array. A citation is mandatory; an empty array is a schema violation and triggers retry.
4. **Evaluator.** A scoring step assigns each draft a `score` in `[0, 1]`. The top score is the default selection in the approval drawer; the others remain attached to the exception so the operator can pick an alternate.
5. **Escape hatch.** If every draft is policy-blocked or every worker failed, the orchestrator returns a single recommendation with `action_type = EscalateToManager` (per `docs/architecture.md` §6.2).

## Allowed function calls

Only the deterministic functions in `functions/`:

- `functions/reconciliation/match.ts`
- `functions/reconciliation/classify.ts`
- `functions/policy_checks/allow.ts` (read-only — policy results come in pre-computed)
- Read-only ontology lookups via OSDK (deferred to Foundry deployment; local shim uses in-memory fixtures)

The flow **never** writes to the ontology directly. Writeback only happens via the approval drawer (task 4.5) → `functions/writeback/typed-actions.ts` (task 2.4) → OSDK action invocation.

## Failure handling

- **Worker fails** → `missing_evidence = true`, the corresponding worker's findings are absent from the draft, the evaluator scores degrade-confidence drafts lower.
- **All workers fail** → escalate (per the escape hatch above).
- **Schema-invalid output** → retry once with the validation error appended; second failure surfaces "no recommendation available" and marks the exception for manager review.
- **Evaluator returns no plans** → escalate.

## Pattern map

- **Orchestrator-workers** — this flow's core shape.
- **Parallelization** — three workers run concurrently.
- **Evaluator-optimizer** — scoring step.
- **Routing** — `exception_type` determines which actions are eligible.
- **Structured output** — schema-validated per `RecommendedResolution`.
- **Guardrails** — policy checks gate the draft set; schema gates the output.
- **Citations** — non-empty citation array is a hard requirement (architecture §6.1).
