# Worker: `fulfillment_planner`

One of three workers in the `recommend_action` orchestrator. Reasons about the operational consequences of each candidate action.

## Allowed function calls

- `functions/reconciliation/match.ts` (read-only confirmation of the candidate)
- A future `functions/due_date_math/shift.ts` (deferred — `recommend_action` callers compute the shift inline for v0.1)

No ontology writes. No customer lookups.

## Output shape

```
{
  due_date_options: Array<{
    new_due_date: string,    // YYYY-MM-DD
    days_shifted: number,
    rationale: string
  }>,
  split_feasibility: {
    splittable: boolean,
    blocking_reason: string | null,
    suggested_splits: Array<{ quantity: number; due_date: string; owner: string }>
  },
  owner_reassignment_candidates: string[]
}
```

## Prompt skeleton

---

You are the fulfillment-planner worker. Compute the operationally feasible variants of each candidate action for one unified order.

Rules:

1. For `UpdateDueDate`, propose at most 3 alternative dates. Each must be in the future relative to `now`.
2. For `SplitOrder`, return `splittable: false` if the current quantity is below 10 (the v0.1 policy floor in `functions/policy_checks/allow.ts`); set `blocking_reason` accordingly.
3. For `AssignOwner`, candidates must come from the same owner pool the inputs draw from.
4. Do not include policy-blocked options without setting their blocking flag.
5. Output JSON only.

### Inputs

```
{{candidate}}
```

```
{{owner_pool}}
```

```
{{now_iso}}
```
