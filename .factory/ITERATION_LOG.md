# Iteration log

## 2026-12-20 — Factory bootstrap (bootstrap item)

- **Control state:** running (default).
- **Shipped:** Factory setup in one branch/PR (`factory/setup`): updated `AGENTS.md` (product,
  stack contract, commands, docs/records, publish rules, key rules), added
  `.agents/skills/project-factory/SKILL.md`, added `.factory/` records with the deep audit results
  in `BACKLOG.md`, `DECISIONS.md`, `PROJECT_STATE.md`, `ARCHITECTURE.md`, `REQUIREMENTS.md`,
  `QUALITY_STANDARDS.md`, `METRICS.md`, `CONTROL.md`, `EXECUTION_STATE.json`.
- **Audit scope:** 8 read-only subagents with file:line evidence: project scout, architecture,
  front end (real browser at desktop 1440×900 and phone 390×844, light/dark, 19 screenshots),
  Rattle/policy kernel, quality (full checks repeated, flake analysis, weak/empty tests),
  security/reliability, GitHub hygiene, incomplete work.
- **Key findings that shaped the backlog:** empty-run search unreachable; phone run header ~40%
  viewport; README has no screenshots/diagrams and uses undefined internal terms; section 9 of
  `docs/rattle-backend-plan.md` and ADR 0007 consequences stale; secret-directory bypass when the
  project root itself is a secret dir; gate temp files not 0600/0700; full-log sync reads and SSE
  unbounded buffering; policy source label dropped at runtime; background-toast e2e race; vault
  uses fixed paths and injects placeholder text; launcher `stop` cannot stop a nohup fallback
  daemon.
- **Checks at base `76e5e16`:** tests 168 pass local with proved binaries (166 pass + 2 honest
  Rattle parity skips without binaries — CI case), typecheck pass, build pass, roles pass, e2e
  38/38, seeded render-check PASSED, `npm audit` 0 vulnerabilities. Factory PR checks: recorded
  on the PR; changes are docs and records only.
- **Base/merge commit:** `76e5e16` (main before this PR). Merge commit for bootstrap: see
  `EXECUTION_STATE.json` `last_merge_commit` (updated after merge).
- **Open decisions:** D-05 through D-14 recorded in `DECISIONS.md`; standing decisions D-01–D-04
  preserved.
- **Next item:** B01 — Search and All runs available from an empty run.
