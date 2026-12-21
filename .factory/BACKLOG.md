# Open backlog

Open items only. Completed item records are archived outside the repo and summarized in
`LOG.md`.

## B40 — Risk-tiered autonomy

- **Status:** queued
- **Why:** one approval per reversible edit slows routine work, while one-way doors (delete,
  force-push, publish, spend, live service changes) must always ask. Tiering by risk keeps the
  user in control where it matters and out of the way where it is safe.
- **Scope:** classify edits reversible vs one-way; reversible edits in a turn can proceed after
  one batch approval per turn; one-way doors always ask individually with explicit copy; record
  the chosen tier and approval reason; no silent widening of existing permissions or policy
  kernels.
- **Done test:** unit tests prove reversible batch approval covers only reversible edits and
  one-way doors still prompt individually; e2e shows one batch approval for reversible edits and
  an individual prompt for a one-way door; revert proofs fail without each guard; full check set
  green.
- **Risks:** a wrong classification could auto-approve a destructive action; must fail closed and
  keep the existing policy/gate rules authoritative.

## Standing duties

- Routine dependency bumps (patch and minor updates and lockfile refreshes) are the factory's job
  under Cayleb's name, done in normal feature PRs. Dependabot stays enabled only for security
  alerts and security updates.
