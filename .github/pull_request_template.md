<!-- What changed, why, and how you proved it. Keep it short. -->

## What and why

<!-- The problem this solves and the change you made, in a few sentences. -->

## Task

<!-- Link the issue, backlog item (e.g. B21) or decision. Write "none" if there is no task. -->

## Checks run

- [ ] `npm test` (215 pass with Rattle binaries; 213 pass + 2 parity skips without them)
- [ ] `npm run typecheck`
- [ ] `npm run build`
- [ ] `npm run roles`
- [ ] `npm run e2e` (43 checks)
- [ ] Seeded render-check on a free port (fake fx, `/compact`), PASSED
- [ ] `npm run design:check` (baseline: 2 findings, no new findings)
- [ ] Docs and `CHANGELOG.md` updated if behavior or user-visible text changed
- [ ] Screenshots replaced if UI changed (sanitized, no private paths)
- [ ] `.factory/` records updated (backlog, log, state, metrics) when factory work

## Could not run

<!-- Name any check you did not run and why. Write "none" if all checks above ran. -->
