# ADR 0006 — Public publication: licence, CI and mirror-by-default honesty

- Date: 2026-12-19
- Status: accepted under the owner's standing publication authority in the 2026-12-19 brief
  ("autonomously manage, maintain, improve and publish"); licence choice recorded here so it can
  be changed in one commit if the owner prefers different terms.

## Context

Fleet IDE ran only on this machine: no git remote, no licence, no CI, no changelog, and a README
whose quick start 404'd on a clean clone (the daemon serves `web/dist`, which is git-ignored and
never built by the documented steps). A full-history gitleaks scan was clean (23 commits, no leaks)
and a clean clone passes `npm test` (gate-core parity honestly skipped without the binary),
typecheck, build, roles and the fake-fx e2e suite — so publication was unblocked.

## Decision

- **Repository**: `cayleb-james2008/stolos`, public, default branch `main`. Releases are tagged
  from `main` with notes drawn from `CHANGELOG.md`.
- **Licence**: Apache-2.0 for project code (`LICENSE`, `NOTICE`). Apache-2.0 is compatible with
  the Apache-2.0 parts already vendored (Rattle, Tremor raw, AI Elements) and the MIT parts
  (house libraries, shadcn-style registry components); per-component notices live in `NOTICE`,
  `web/THIRD-PARTY-LICENSES/` and `web/STACK.lock.md`. Geist fonts stay under OFL 1.1.
- **CI never claims the proved core**: `core/build/fleet-gate` is a git-ignored local artifact
  (built by `npm run core:prove`). CI runs tests/typecheck/build/roles plus the browser suite in
  mirror mode and says so in the log; `source: "rattle"` may only appear where the binary ran.
- **Live daemon boundary unchanged**: publishing code does not restart or rebuild the running
  `fleet-ide` service on `:4780`. That still happens only on request.
- **Honest-proof residual risk, stated plainly**: the shell classifier is a string classifier.
  Inline interpreter code (`node -e`, `python -c`) and arbitrary named scripts count as script
  checks by design (ADR 0004), and unrecognised compound shell (`source`, alias/function bodies)
  can still hide inside an otherwise-verifying command. The real gate is the owner's approval of
  each command in the permission card; the classifier keeps inspection/navigation/no-op writes
  from minting a false VERIFIED, and the 2026-12-19 second hunt closed the reproduced bypass
  classes (mutating subcommands counted as checks, wrapper long-flag values, curl/sed/awk write
  forms, `uv` top-level mutations, title-fallback checks, symlinked static files).

## Consequences

- Anyone can clone, `npm --prefix web ci && npm run build`, and run the full check set without
  `fx`, the vault, or the Rattle toolchain; real agent turns still need `fx` logged in.
- Dependabot proposes weekly npm (web) and Actions updates; security fixes are noted in the
  changelog.
- Re-licensing or flipping visibility later is a one-commit/docs change; nothing in the code
  depends on the licence choice.
