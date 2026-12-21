# Roadmap and limits

## Status

Stolos is a local-first app for one user on one machine. It has no accounts, cloud sync or
collaboration.

- **Rattle is a research preview.** It is not production ready, is not maintained or security
  audited, and its proved kernels target x86-64 Linux. Moving more backend logic into Rattle is
  planned, not done. See the [Rattle backend plan](rattle-backend-plan.md) and
  [Rattle backend](rattle.md).
- **Linux only today.** The native window needs GTK3 and WebKit2GTK 4.1; without them, use the
  browser page.
- **Real turns need `fx`.** Stolos does not vendor the engine. Stolos checks that the `fx`
  binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run
  fails with the `fx` login error.
- **Solo runs.** Stolos runs one agent per run and does not create subagents.
- **ACP support.** Stolos implements three inbound ACP methods:
  `session/request_permission`, `fs/read_text_file` and `fs/write_text_file`. Other inbound
  requests get a method-not-implemented error. Unknown `session/update` variants show one
  visible notice per variant in a run episode, naming the variant, instead of being dropped
  silently.
- **Vault memory is optional.** Fleet Method reads `decisions.md`, legacy `lessons.md` and
  accepted `lessons.index.md` from the vault path (default `~/Work/vault`). `lessons.index.md`
  has one line per accepted lesson, a hard cap of 50 lines, 160 characters per line and a
  2,000-token budget. Full lesson bodies stay in `lessons.json` and load on demand in the Lesson
  inbox. A configured path that is missing, unreadable or unsafe fails the run with an error
  shown in the app; a corrupt store fails visibly without a partial write.
- **Single user, single machine.** Loopback only, by design. There are no accounts, cloud sync
  or collaboration.
- **What the verdict does not say.** `VERIFIED` means a recorded check command exited
  successfully after the last edit, or every done-contract criterion matched its baseline and
  passed after the last edit. It still does not prove the criteria cover every part of the
  user's request.

## Planned work

The Rattle plan lists the later phases: more policy rules, receipt and recovery helpers, and a
planning kernel that selects agents and skills. The TypeScript daemon stays the HTTP, ACP,
process and storage layer until Rattle supports those workloads and has a release path. See
[Rattle backend plan](rattle-backend-plan.md).

Non-goals today: remote hosting, multi-user accounts, cloud sync and subagents.
