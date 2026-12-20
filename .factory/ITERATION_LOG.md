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
- **Base/merge commit:** base `76e5e16`; merged as PR #43 in merge commit
  `d91e591c3ddfaa492c7f07b56847f622cc36402a`. CI on PR #43: verify job pass (30s), browser
  end-to-end pass (3m42s). Independent review found 5 docs-only must-fix issues (home path in
  SKILL.md, B02/B20 overlap, B04 blocked by owner decisions, vague R6 done test, R1 shell-approval
  wording); all fixed before merge.
- **Open decisions:** D-05 through D-14 recorded in `DECISIONS.md`; standing decisions D-01–D-04
  preserved.
- **Next item chosen:** B01 — Search and All runs available from an empty run.

## 2026-12-20 — B01 Search and All runs available from an empty run

- **Why:** A new empty run hid the search trigger (`ChatHeader.tsx:177-190`), so Search and All
  runs were unreachable from the common starting state.
- **Change:** Removed the `transcript.items.length > 0` gate around the run-search `FocusSheet`
  in `web/src/ide/ChatHeader.tsx`; added e2e check on a fresh run that the trigger opens the
  sheet and the All runs tab is reachable, then closes it (`web/scripts/e2e.mjs:186-195`).
- **Implementer:** one implementer subagent, branch `factory/b01-empty-run-search`, commit
  `0e5bbd4`; independent read-only review verdict: safe to merge (evidence `ChatHeader.tsx:177-190`,
  `RunSearch.tsx:87-150`, `e2e.mjs:186-195`).
- **Checks (branch, exit 0):** `npm test` 168/168 pass 0 skipped with proved binaries; typecheck
  pass; build pass; roles `role-coverage: ok`; `npm run e2e` PASSED 39 checks (up from 38);
  isolated seeded render-check on port 4893 PASSED (product).
- **PR/CI:** PR #44, merge commit `1e598ba42c96049ddd7a066c73a804f4f67f8bcb`; CI verify pass 32s,
  browser end-to-end pass 3m38s.
- **Records updated:** B01 done, metrics/e2e 39, next item B02.
- **Next item:** B02 — Bring README and GitHub presence to taste-skill polish.
