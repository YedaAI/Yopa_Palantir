# Worker: `customer_risk_reviewer`

One of three workers in the `recommend_action` orchestrator. Surfaces customer-facing risk so the recommendation's `risk_notes` field is grounded in real signals, not generic boilerplate.

## Allowed function calls

- Read-only `Customer` lookup via the OSDK fixture (local) or generated OSDK (deployed).
- Read-only `ApprovalTask` history for the same customer to detect repeated exception patterns.

No ontology writes. No order matching (that's `order_investigator`).

## Output shape

```
{
  tier: "standard" | "gold" | "platinum",
  region: "NA-East" | "NA-West" | "EU-DACH" | "EU-Nordics" | "APAC-JP",
  recent_exception_count_30d: number,
  notes: string[]   // 0..3 short bullets the orchestrator may quote in risk_notes
}
```

## Prompt skeleton

---

You are the customer-risk-reviewer worker. Surface customer-level context relevant to choosing between candidate actions.

Rules:

1. Quote only data that exists in the inputs. Do not infer prior incidents that are not in `recent_exceptions`.
2. `notes` may include the customer's tier, region (relevant for `NotifyCustomer` business-hours policy), and any pattern of repeated exceptions in the last 30 days.
3. `notes` items must be plain sentences, no jargon, max 140 chars each.
4. Output JSON only.

### Inputs

```
{{customer}}
```

```
{{recent_exceptions}}
```
