# Pull request

## Summary

<!-- 1–3 bullets on what changed. Why over what. -->

-

## Related issue

<!-- Optional: link the issue this PR closes or progresses. -->

Closes: #

## Test plan

- [ ] `pnpm -r typecheck` passes
- [ ] `pnpm -r lint` passes
- [ ] `pnpm --filter @yopa/functions test` passes (if touching `functions/`)
- [ ] `pnpm --filter @yopa/evals eval:policy` passes (if touching `policy_checks` or `evals/`)
- [ ] Manual UI check (if touching `app/`)

## Public-vs-commercial check

- [ ] Nothing in this PR belongs outside the public repo per `docs/open-source-scope.md`.

## Notes for reviewers

<!-- Anything non-obvious. Edge cases you considered. Decisions you made and why. -->
