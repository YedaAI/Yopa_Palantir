# `summarize_exception` — spec

AIP Logic flow that takes one `OrderException` plus its `UnifiedOrderCandidate` context and produces a human-readable summary the operator app shows above the recommendation panel.

## Inputs

| Name | Source | Notes |
|---|---|---|
| `exception` | `OrderException` row | The one being summarized. Includes `exception_type`, `severity`, `opened_at`. |
| `candidate` | `UnifiedOrderCandidate` | Provides both source-A and source-B rows so the prompt can highlight the divergent fields. |
| `customer` | `Customer` row | Used for tier and region context — never quoted directly, only as background. |

## Output

Conforms to `schema.ts` (`SummarizeExceptionOutput`). One paragraph summary, one-line headline, 2–5 bullets, and the list of fields whose divergence drove the exception.

## Allowed function calls

**None.** This flow is pure summarization — it does not call functions or read further from the ontology. The orchestrator (`recommend_action`) is where worker fan-out happens.

## Failure handling

- **Schema-invalid output** → AIP Logic retries once with the validation error appended to the prompt (per `docs/architecture.md` §6.2). On second failure the operator app shows "summary unavailable" and renders the raw exception fields instead. The summary is never silently replaced with free-form text.

## Pattern map

- **Routing** — the structured `exception_type` returned here is what the inbox uses to bucket exceptions visually.
- **Structured output** — schema-validated; no free-form prose past the bullet list.
