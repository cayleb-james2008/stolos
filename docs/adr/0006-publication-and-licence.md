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
- **Licence**: MIT for project code (`LICENSE`, `NOTICE`; changed from Apache-2.0 by the
  2026-12-19 amendment below). Third-party parts keep their own terms — Apache-2.0 (Rattle,
  Tremor raw, AI Elements), MIT (house libraries, shadcn-style registry components), ISC
  (Lucide), OFL 1.1 (Geist fonts); per-component notices live in `NOTICE`,
  `web/THIRD-PARTY-LICENSES/` and `web/STACK.lock.md`.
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

## Amendment — 2026-12-19

The owner switched the project licence from Apache-2.0 to MIT ("Yesz and go with MIT") in the same
message that approved restarting the live daemon. `LICENSE` now carries the MIT text with the
project copyright line; `NOTICE`, README and `package.json` (`"license": "MIT"`) updated to
match, and the v0.1.0 release notes corrected. Third-party component licences are unaffected.
