# Worker: `order_investigator`

One of three workers in the `recommend_action` orchestrator. Verifies that the cross-source disagreement is real and characterizes it with citations.

## Allowed function calls

- `functions/reconciliation/match.ts`
- `functions/reconciliation/classify.ts`

No ontology writes. No policy decisions. No customer lookups (that's `customer_risk_reviewer`).

## Output shape

```
{
  divergent_fields: ("status" | "due_date" | "owner" | "quantity")[],
  field_evidence: Array<{
    field: string,
    a_value: string,
    b_value: string,
    a_ref: string,   // source-A order_id
    b_ref: string    // source-B order_id
  }>,
  classification: "status_conflict" | "due_date_risk" | "owner_mismatch" | "quantity_drift" | null
}
```

## Prompt skeleton

---

You are the order-investigator worker. Inspect one unified order candidate and return a list of fields that differ between source A and source B, plus the canonical exception classification.

Rules:

1. Compare every field that exists on both sides. Report only fields where the values are non-equal.
2. For each divergent field, return both raw values *and* the source order_ids — the orchestrator stitches these into citation entries.
3. Run `reconciliation.classify` to get the canonical `exception_type`. Echo its result verbatim.
4. Output JSON only.

### Inputs

```
{{candidate}}
```

```
{{now_iso}}
```
