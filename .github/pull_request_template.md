<!-- What changed, why, and how you proved it. Keep it short. -->

## What and why

<!-- The problem this solves and the change you made, in a few sentences. -->

## Task

<!-- Link the issue, or name the item of the list and its step (e.g. 10a). Write "none" if there is no task. -->

## Checks run

- [ ] `npm test` (server; tests that need the sealed box skip where it cannot start)
- [ ] `npm run test:web`
- [ ] `npm run typecheck`
- [ ] `npm run build`
- [ ] `npm run flows`
- [ ] `npm run e2e`
- [ ] `npm run shots` if the screen changed, and the pictures looked at
- [ ] Docs and `CHANGELOG.md` updated if behavior or user-visible text changed

## Could not run

<!-- Name any check you did not run and why. Write "none" if all checks above ran. -->
