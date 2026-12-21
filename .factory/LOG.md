# Log

One or two lines per item. Older detail is archived outside the repo.

- Bootstrap — factory setup, records and iteration skill.
- B01 — Search and All runs reachable from an empty run.
- B02 — README and GitHub presentation polish.
- B03 — Compact phone run header.
- B04 — Settings shows the real daemon port.
- B04b — Settings theme names and permission-mode copy.
- B05 — Readable all-runs proof snippets.
- B06 — Configurable vault memory path.
- B07 — Real `fx` login guidance and optional local real-fx smoke.
- B08 — Refuse project roots inside secret directories.
- B09 — User-only temp permissions for gate receipts.
- B10 — Bound daemon log reads and search cost.
- B11 — Bound SSE buffering and daemon memory on slow clients.
- B12 — Expose policy source/hash in runtime events.
- B13 — Complete Rattle fallback and timeout tests.
- B14 — Fix launcher stop fallback.
- B15 — Path TOCTOU and permission/steer robustness.
- B16 — Add missing behavior tests.
- B17 — Stop background-toast e2e race.
- B18 — Gate/policy spawn off the event loop and smaller temp handling.
- B19 — Fix stale docs contradictions.
- B20 — GitHub hygiene polish.
- B21 — Structural cleanup after features, including ProofDetail layering.
- B22 — Unimplemented ACP and feature honesty (solo runs, ACP notice).
- B23 — Design guardrails for the factory.
- B24 — Migrate remaining Radix primitives to Base UI.
- B25 — State load and save failures do not lose saved workspaces.
- B26 — Daemon shutdown waits for or kills the `fx` child.
- B27 — Approval resolution survives close, cancel or reconnect.
- B28 — Gate events stay in turn order.
- B29 — Forged receipts and hidden shell writes cannot fake or hide proof.
- B30 — File I/O rejects FIFOs, writes atomically, snapshots the executed edit.
- B31 — Phone running composer controls do not overlap.
- B32 — Modals and phone sheets contain focus and keep content reachable.
- B33 — Tighter local secret and data-file boundaries.
- B34 — Dropped event logs visible; lesson helper bounded.
- B35 — Folder picker and stop/steer covered end to end.
- B36 — Build page and user docs match shipped behavior.
- v0.4.0 — Release and GitHub hygiene closeout.
- B37 — Evidence-linked Retro lessons.
- B38 — Proof contract before edit.
- B39 — Replay-linked proof ledger.
- Live daemon — Rebuilt and restarted on current main; one real `fx` turn verified proof and undo.
- Records — Collapsed factory records, archived old detail outside the repo, and removed routine
  Dependabot version-bump config while keeping security alerts and security updates on.
- B40 — Risk-tiered autonomy: reversible per-turn batch approval, one-way doors always ask
  with a plain reason, and receipts name batch approval.
- v0.5.0 — Release: proof replay links, risk-tiered autonomy, neutral unchecked-edit Run
  check, and repository hygiene.
- B41 — Recent project run memory: new sessions in a workspace receive a short bounded summary
  of the last three runs (prompt, proof, edits, checks) from saved history.
- B42 — Run history summary tells the agent to answer past-work questions from it without
  probing, inside the same bounded block.
- v0.6.0 — Release: answers from recent run history without probing, and quiet read-only shell
  probes.
- B43 — Read-only shell allowlist: exact allowlisted probes (`git status`, `git diff`, `pwd`, …)
  run without a prompt, name their rule in the receipt, and stay visible in replay.
- B44 — Proof gaps: invalid/malformed contract blocks show a neutral unusable-check-plan note
  with the same one-tap Run check (parse error stays in the receipt record); successful
  one-way-approved outside-workspace deletes end `DONE` ("Done and recorded, nothing to check")
  with the approval named in the receipt, never `NEEDS_CHECK`.
- B45 — Proof truth: receipts record the exit status of every shell command, failed commands end
  `NOT VERIFIED` and are never `DONE`, and late valid contracts run against the final edit.
  Mixed edits with a one-way delete and successful generic one-way shell commands end `DONE`
  with every approval named when nothing can be checked (or stay neutral with Run check when a
  check applies); failed checks never become `DONE`.
- v0.7.0 — Release: shell exit status and failed commands in proofs, late done contracts,
  honest one-way outcomes, proved-binary rebuild in update-live.
- B46 — Per-turn undo: **Undo this turn** restores every workspace file a turn changed in one
  action, including approved shell writes, and names files it cannot restore (outside delete,
  changed outside the app, too large or conflicting) with a partial result that never reads as
  fully undone. The turn receipt and Changes list show the restored state, and undo state and
  results survive reload; per-file snapshot restore stays, and no-change turns show no control.
- B47 — Warning and proof wording: broken skill links show one plain warning with their paths
  (once, across turns, runs and reload) while real skill loading errors stay visible; failed
  shell commands name the command in the one-line `NOT VERIFIED` summary, with receipt unchanged.
- v0.8.0 — Release: per-turn undo, one plain notice for broken skill links, failed command named
  in the `NOT VERIFIED` summary.
- B48 — Proof wording: failed checks name the failing test or command in the one-line summary
  (only the failing test is named when others pass), check-only turns show `CHECK_PASSED` or
  `CHECK_FAILED` instead of `NO CHANGES`, and partial undo names each not-restored file once.
  Receipts, `VERIFIED`, `NOT VERIFIED` and `FAILED` stay strict/unchanged.
- B49 — Reversible shell writes: simple inside-workspace writes by a safe producer with `>`/`>>` to plain relative paths are `reversible` when the turn undo baseline can snapshot every target, covered by the turn grant and restored by undo; deletes (`rm`), writes outside the workspace, unknown commands (`make deploy`), package/network/git-history commands and unsnapshotted writes stay `one-way` and always ask. The card and receipt share plain tier words and reason text, and a reversible shell write with no check ends neutrally with the tier named in the receipt.
- B50 — Fewer approval clicks: on a reversible card, **Approve reversible edits for this turn** is the main button and Enter action, with a plain coverage line before the click (reversible edits, checks, and inside-workspace shell writes with an undo snapshot for this turn). The existing turn grant covers the remaining reversible edits, checks, and snapshot-backed shell writes, so several edits plus a reversible shell write need one approval; one-way steps (`rm`, outside writes, unknown commands, network/installs) still ask every time. **Allow once** remains as an explicit one-step option, and receipts keep the tier and reason in the same words.
- B51 — Stable composer first paint: Attach image stays visible and enabled through a brief connection loss (it was disabled by the connection banner `blocked` state and dropped from the control list, shifting Change model or permission mode into its slot), and Change model or permission mode always renders from the default "Model" label instead of waiting for model state. `web/scripts/load-stability.mjs` loads the seeded page 20 times at 1440-light, 390-light and 1440-dark, and also checks disconnected and slow-model loads.
- B52 — Real-agent done contracts: the method prompt gives the exact `<done_contract>` JSON shape and tells the agent to run its check after any later command that could change files or state; a criterion label a model omits is derived from its check or artifact, a stray closing tag after complete criteria is tolerated, and an explicit blank label or malformed body stays invalid. Failed shell commands that `fx` reports without a numeric exit code are recorded as exit 1 (timeouts keep no exit code), so a real failing contract baseline is a baseline failure instead of `INCONCLUSIVE`. In real `fx` runs, Task 1 and Task 2 now verify with valid contracts, and Task 2 ends `VERIFIED` instead of `NEEDS_CHECK`. When a malformed plan still coexists with a verified legacy check, the proof note now says the recorded check passed instead of asking for a check.
- B53 — Harmless shell probes and composite checks: the existing read-only allowlist and Rattle policy mirror now handle grouped subshells and in-workspace `cd X && ...` chains, and a chain of read-only steps plus an allowlisted check (for example `pwd && git status && npm test`) is a reversible check covered by the turn grant, recorded as a check and never as an edit. Read-only probes stay off the edit list, so Task 5's outside delete ends `DONE` with one click; successful one-way changes without a check keep a neutral note naming the one-way tier. Unknown wrappers, `make deploy`, installs, network calls, redirection, `||`, outside `cd` and other unsafe shapes still ask one-way every time.
- v0.9.0 — Release: permission modes (Ask, Auto, Full access), autonomous continuation and check repair, automatic check after an edit with an `UNPROVEN` end and Run check, approval card labels that match the grant, README split into pages, and the real use suite with its baseline.
- B54 — Card copy from turn scope: a reversible permission card gets its main label, one-line coverage and Enter hint from what the grant covers in that turn. A check-only turn shows **Approve check commands for this turn** and names the check command or group, with no mention of edits; edit and mixed turns keep **Approve reversible edits for this turn** and today's one-click grant and Enter shortcut. Receipts stay unchanged and honest (`approval check ... batch_approval reversible Runs a check command; no external effect.`).
- v0.10.0 — Release: faster runs with fewer model rounds and file preload (real use suite 169.6 s to 102.3 s, 10 of 10 tasks done, 3 clicks unchanged, 7 VERIFIED), and stricter one-way approval for shell writes with `2>`, `&>` or `>|`, `find -exec`, `git clean -f` and `truncate`.
