# ADR 0007 — Hardening pass: payload bounds, concurrency locks, honest liveness, CI gates

- Date: 2026-12-19
- Status: Partly superseded by 0013: the client file-write guard and the proof gate are gone; payload bounds, fail-soft saving and CI scanning stay

## Context

After v0.1.0, four read-only scouts (product/UX, security/reliability, architecture/
performance, GitHub stewardship) were run against the published tree. The proof gate
itself needed no further work — two prior iters had already hunted its classifier —
but the scouts found reproduced defects around it: the ACP write path lacked the
read path's secret-file guard, persistence threw from timers, remove/close and
compact/prompt raced, agent payloads were unbounded, the composer draft leaked
across runs, a dead daemon left the header claiming "Running", a missing `fx` binary
surfaced only as a transient toast, the launcher ignored custom ports, Dependabot
alerts and private vulnerability reporting were off despite SECURITY.md saying
otherwise, `main` had no branch protection (merges cancelled CI), the v0.1.0 tag
still carried Apache-2.0 text, and 17 of 35 web dependencies were never imported.

## Decision

- **Write-side secret guard:** `fs/write_text_file` mirrors the read guard (resolved
  AND lexical path) in the handler, at approval re-check, and inside
  `performFsWrite` itself, so no caller can bypass it. Snapshot restore refuses
  while a turn/connect is active (409) and refuses missing/size-mismatched payloads
  (400) instead of truncating the target.
- **Fail-soft persistence:** `saveNow` and `appendEvent` log and continue (once per
  distinct append error) rather than throwing into timers/emit callers; in-memory
  state is kept and the next save retries.
- **Concurrency:** destroy-close tombstones the session id (`closingSessions`) so
  prompt/attach/spawn refuse during teardown; one `promptInFlight` flag serializes
  prompt/compact/rename `session/prompt` senders. Steering during a turn is unchanged.
- **Payload bounds at ingest:** ACP lines cap at 16 MB (close on violation); tool
  input/output/content strings cap at 200 KB (head for inputs, tail for outputs —
  exit-status parsing reads the tail, so verdicts are unaffected); prompt text caps
  at 256 KB; agent fs reads refuse files over 2 MB by stat; `performFsWrite` stats
  before reading previous bytes. Folder listings stop after cap+1 visible entries
  (measured 1.39 s → ~0.09 s on 40,000 entries). `readEvents` caches parsed logs by
  size+mtime.
- **Honest liveness/onboarding:** per-run composer drafts; SSE disconnect state with
  a persistent banner and blocked composer; `fx.ready` in state/health with setup
  guidance when absent; typed absolute paths in the folder browser.
- **Repo/CI:** ruleset on `main` requires a PR and both CI jobs (no force-push, no
  deletion); vulnerability alerts, automated security fixes and private vulnerability
  reporting enabled to match SECURITY.md; gitleaks over full history (SHA-pinned);
  render-check runs in CI against an isolated daemon seeded with a completed turn;
  Dependabot groups npm minor/patch.

## Consequences / deferred, with reasons

- Whole-log paging and tail-scan restart recovery remain deferred: measured logs are
  tens of KB, the prompt cap prevents the worst growth (one persisted line), and the
  stat cache removes repeated-parse cost on session GETs. Revisit when a real log
  approaches the 256 KB compaction threshold.
- Bundle code-splitting remains deferred: the app is loopback-served (network cost
  ~0), the >500 KB chunk warning is structural (motion/assistant-ui/base-ui stay in
  the main chunk), and lazy dialogs only defer a slice. Revisit with a measured
  parse-time problem, not the warning.
- Large-module splits (engine/App/Dialogs/tools) remain churn-only until a change
  already touches the seam; new helpers go in small focused modules (e.g.
  `buildPage.ts`, `util.ts` guards). Render-check in CI (this ADR) is the safety net
  that makes future UI splits safer.
- The live daemon on :4780 still runs the pre-iter build until the owner approves a
  restart; publishing code never restarts it (ADR 0006 boundary unchanged).

### Updated (2026-12-20): implemented since this ADR

The bullets above are the 2026-12-19 status and stay as history. Since then:

- **Whole-log paging shipped in v0.3.0:** replay loads the newest 300 compacted events first and
  **Load earlier history** fetches older pages through `GET /api/sessions/:id/events`
  (`server/src/session-paging-http.ts`, e2e coverage). Tail-scan restart recovery still waits;
  `recoverInterrupted()` still reads the stored session events.
- **Web bundle code-splitting shipped in v0.3.0:** `React.lazy`/`Suspense` load secondary dialogs,
  sheet bodies and the active-run shell on demand (initial main JS ~1,076 -> ~542 kB raw; see
  CHANGELOG 0.3.0). The main chunk still has the >500 kB warning; further splitting still waits
  on measured need.
- **Large-module splits shipped in v0.3.0:** the engine is `engine.ts` plus 17 `engine-*.ts`
  modules, with App/Dialogs/tools/server/store splits (see CHANGELOG 0.3.0). `server.ts` is 270
  lines after B21 slice 1 moved project read routes to `server/src/routes/projects.ts` (80
  lines); `tokens.css` stays one token sheet.
- **Live daemon:** the :4780 note remains true; the owner's daemon is not restarted or rebuilt
  by factory work.

## Cold-review follow-up (same release)

A fresh-context review of the iter diff reproduced two pre-existing mediums, fixed
before release: masked-exit compounds (||, pipelines, leading !) could mint a
passing check because the classifier discarded operator semantics — they now never
count as checks (pinned && and ; cases unchanged); and the secret-name set missed
credential-shaped data files (token/wallet/seed/private/api_token), now covered by
an extended data-extension pattern while source extensions stay readable. Lows
folded in: launcher nohup port env, CI seeded-turn assertion, actual port in the
sidebar footer, bounded (32) log-parse cache, and the role-coverage registry pruned
to components that exist (27 parts, --registry clean).
