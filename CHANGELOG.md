# Changelog

All notable changes to Fleet IDE (Stolos) are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] — 2026-12-19

First public release. Fleet IDE is a local-first agentic IDE: a loopback daemon, an `fx acp`
engine per run, and a proof gate that only counts real verification commands.

### Added

- Three-column IDE screen (projects/sessions left, agent chat centre, context/proof/method/skills
  right) in flat Night Press / Day Press themes.
- Permission cards with diffs, working-folder display, and expandable full review previews;
  nothing is edited or executed before approval.
- Honest proof receipts: only verification commands count as checks (read-only inspection,
  navigation and file-mutating commands never do), no-op writes are not edits, and every turn
  leaves an inline proof card plus a receipt sheet (VERIFIED / NEEDS_CHECK / FAILED / NO_CHANGES).
- Proof-gate core in Rattle (`core/rattle/src/main.rt`) with a TypeScript mirror fallback;
  `npm run core:prove` builds the Bazel-proved verdict locally. Off the author's machine the
  mirror is used and labelled as such.
- Workspace files sheet (confined, hidden/secret-safe read-only preview), workspace content
  search, and run (transcript) search.
- Image attachments (PNG/JPEG/WebP/GIF, paste/paperclip) sent as ACP image blocks and replayed.
- Undo snapshots of edited files with confirmed restore from the Changes sheet.
- Run changes sheet grouping every changed file with its approved diff, including shell writes.
- Restart recovery (open turns/permissions closed honestly, monotonic event seq), idle engine
  eviction, event-log compaction for long runs, and cross-window removal broadcasts.
- Deterministic browser suite (`npm run e2e`, isolated daemon + fake fx) covering the full
  user path, plus the render-check gate for first-fold questions, spacing, contrast and controls.
- GitHub Actions CI: unit tests, typecheck, build, role coverage, and the browser suite in
  mirror mode (the proved core is a local artifact and is never claimed by CI).

### Notes

- The daemon binds to `127.0.0.1` only. Engine login belongs to `fx`; no credentials are stored.
- State lives in one folder (`~/.local/share/fleet-ide/`); there is no database.

[Unreleased]: https://github.com/cayleb-james2008/stolos/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.1.0
