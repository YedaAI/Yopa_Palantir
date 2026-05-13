# Examples

Runnable terminal walkthroughs against the synthetic fixture. No Foundry tenant required, no model API key required.

| File | Exception type demonstrated | Equivalent UI flow |
|---|---|---|
| [`01-status-conflict.ts`](./01-status-conflict.ts) | `status_conflict` | `app/` → inbox → detail → approval drawer |

## Run

```sh
pnpm --filter @yopa/examples 01-status-conflict
```

The script:

1. Loads the committed CSVs from `sample-data/`.
2. Picks the first seeded `status_conflict` exception.
3. Runs the deterministic `match` + `classify` functions from `@yopa/functions`.
4. Builds a rule-based stand-in for `logic/recommend_action` (no model call) and prints the top recommendation with its citations.
5. Prompts `approve? y/n` on stdin.
6. Emits a fake audit row to stdout reflecting the decision.

It is the same data path the operator app takes — just rendered as terminal text instead of React.
