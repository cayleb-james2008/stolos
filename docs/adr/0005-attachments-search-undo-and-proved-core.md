# ADR 0005 — Attachments, search, undo snapshots, log compaction and the Bazel-proved core

- Date: 2026-12-19
- Status: Partly superseded by 0013: snapshot undo, its routes and the old gate binary are replaced; attachments, run search and log compaction stay

## Context

The 2026-12-19 roadmap pass closed the honest-proof core. The next highest-leverage gaps were
the things a daily driver notices: prompts were text-only even though fx advertises
`promptCapabilities.image`; there was no way to search a long run or the workspace; an agent's
edit could only be inspected, not reverted; long streaming runs wrote every delta to disk and
replayed every delta on reload; and the Rattle gate binary was built with `--unproved` even
though Rattle's Bazel proof path was available on this machine.

## Decision

- **Image attachments.** `normalizePromptImages` in `server/src/tools.ts` validates
  PNG/JPEG/WebP/GIF base64 images (≤4 MB each, ≤4 per prompt); session POST routes accept up to
  24 MB JSON. `Engine.prompt` sends ACP `{type:"image", data, mimeType}` blocks next to the
  text block and records the images on `user.message` for replay. The composer attaches by
  paperclip or paste, shows thumbnails with remove buttons and enforces the same limits; images
  render in the user bubble through a dedicated data part. Steers stay text-only.
- **Search.** `GET /api/projects/:id/search` runs the bounded `searchWorkspace` scan (80
  matches, 1500 files, 20,000 entries, 512 KB per file, 5 per file; skips hidden, secret, binary and common build folders including symlinked
  targets whose resolved path is hidden/skipped; `truncated` only when a match, file or entry
  was actually left out); the Files sheet searches through it and opens a preview from a
  result. The header's **Search** trigger opens `RunSearch`, which searches transcript messages,
  plans, notices, tool output and proofs (`web/src/lib/search.ts`).
- **Undo snapshots.** For an approval-gated write, the engine saves the previous raw bytes
  (base64 + size) read at approval or execution time, and refreshes the same snapshot from
  bytes read immediately before an actual `fs/write_text_file` write, for files ≤2 MB and not
  secret, under `~/.local/share/fleet-ide/snapshots/<session>/`; each write request gets its own
  snapshot key (repeated auto-mode writes keep every state). Previews never save snapshots before
  approval, and denied, failed fs writes and no-op edits keep no snapshot. Updated in B30
  (2026-12-20). `GET /api/sessions/:id/snapshots` lists
  metadata; `POST .../snapshots/:snapId/restore` restores raw bytes (or unlinks a file that did
  not exist), confined to the lexical path under the real workspace root, refusing secret paths,
  directories and paths with any existing symlink component, and emits a notice. The Changes
  sheet lists snapshots per file with a confirmation. Removing a run removes its snapshots.
  Shell writes are not individually snapshotted.
- **Event-log I/O.** `Store.appendEvent` caches expected size+mtime so healthy appends skip
  the torn-line read while a same-size external rewrite still triggers it; `Store.compactSessionLog`
  runs at turn end only over 256 KB with at least 200 merge events (so image-heavy logs are not
  rewritten for a few deltas) and atomically merges consecutive `message.delta` runs and repeated
  `tool.update` events, preserving seq and final state; `Engine.eventsFor` replays the compacted
  sequence (`compactEvents`). `Engine.emit` drops session-scoped events for a removed session so
  late steer/retro callbacks cannot recreate its log.
- **Proved core.** `npm run core:prove` (`scripts/build-rattle-core-proved.sh`) builds
  `core/rattle/src/main.rt` through Rattle's Bazel rules (`rattle_binary` with
  `@rattle//library/std`) in the fixed `core/rattle-proved-build/` workspace using Rattle
  upstream source and the bootstrapped compiler/AnTT, verifies the candidate against the mirror
  first, then installs the binary as `core/build/fleet-gate` (previous kept as
  `fleet-gate.prev`) and keeps `core/build/fleet-gate.theorem`. Current hashes: binary
  `5d251fdcd188703d9c82c76a32195aa662452ae25b52b5182a5b383f33be13ab`, theorem
  `87cc3773008dcdb9e2d064418f49c69c22f4c75df87bb296e1b1cd09c07dbfec`. The label is
  "Bazel-proved Rattle verdict": Rattle's README leaves the self-hosted compiler, AnTT checker
  implementation and explicitly unproved stdlib modules trusted, and parity with the TypeScript
  mirror is checked by `server/test/gate-core.test.ts`, not formally proved.

## Consequences

- Renders/tests: `npm test` 107/107 (Rattle core parity against the proved binary),
  typecheck, build, `npm run e2e` 24/24 (changes restore, run search, files search, image
  attach + reload), `render-check` product pass at 1440/390 light/dark + reduced motion.
- The server's session POST body limit is 24 MB (images); other endpoints stay at 2 MB.
- Old logs remain readable; compaction is lossless for transcript state and keeps monotonic
  seq. Snapshots grow with edits but are bounded to ≤2 MB per edit and removed with the run.
- `npm run core:build` remains available for a quick unproved CLI build; that build must be
  labelled "Rattle-built core", never proved.
