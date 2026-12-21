# Owner decisions

Decisions are recorded here with their date and source. Cayleb said "use your defaults" on
2026-12-20 09:56 ET; the resolutions below apply those defaults and Cayleb can overrule any of
them. Items marked "standing" are current owner decisions preserved as-is and not to be changed
without a new explicit owner message.

## Standing decisions to preserve

- **D-01 Live daemon `:4780`.** Amended 2026-12-20 22:28 by owner message: the owner's assistant
  and the factory may rebuild and restart the live daemon on `:4780` when asked, and it must be
  brought to current `main` now and again after each release; it must not be left on an older
  version (use `scripts/update-live.sh`). Tests still use isolated free ports.
- **D-02 In-app git commit/status workflow.** Leave the existing in-app git commit/status flow
  alone; it is the owner's design.
- **D-03 Old demo run data.** Do not delete or migrate the old demo run data.
- **D-04 Kairos visual look.** Keep the Kairos look unless the owner asks to change it.

## Resolved decisions (2026-12-20, Cayleb: "use your defaults")

- **D-05 Fleet coordinator / delegation scope — resolved; implemented in B22 (PR #100, merge
  `a0cac50399d4b489fb0c291cd94a03c888f481a3`).** Do not build a coordinator now. Narrow
  `GLOSSARY.md`, README and right-rail copy to solo runs. The right-rail delegation label must
  not imply real delegation that does not exist. Shipped: right-rail delegate heuristic/count
  removed, `Skills` section with solo-run line; README and GLOSSARY state solo runs, no planned
  coordinator or Delegate entries.
- **D-06 ACP coverage scope — resolved; implemented in B22 (PR #100, merge
  `a0cac50399d4b489fb0c291cd94a03c888f481a3`).** Keep inbound ACP support at the 3 implemented
  methods and say so in the docs. Unknown `session/update` variants must surface a visible notice
  instead of being dropped silently. Shipped: 3 methods unchanged, one `warn` notice per unknown
  variant per runtime episode naming the variant, README/GLOSSARY/ACP sentence.
- **D-07 Vault memory path — resolved; implemented in B06 (PR #96, merge
  `43a7374887028cae27feb222765c462dab1ca9ec`).** Make the vault path configurable (setting `vaultPath`
  and env var `FLEET_IDE_VAULT`) with `~/Work/vault` as the default; saved setting > env > default.
  When a file is absent, omit the text entirely; no "(decisions.md not available)" placeholder.
  Document it in README requirements (and INSTALL); configured invalid/unsafe/unreadable paths fail
  visibly at point of use and the unbacked project-note instruction is removed.
- **D-08 Real `fx` login probing — resolved; implemented in B07 (PR #98, merge
  `e11267bbc1d4b563bf6b19de5f1a28658def1526`).** Stolos does not probe login. Copy states that
  Stolos checks the `fx` binary exists and is executable, login belongs to `fx`, and a logged-out
  `fx` fails with the `fx` login error when a run starts. Optional local real-fx smoke script
  documented and run once locally (fx 0.0.21, 2026-12-20, passed), never in CI.
- **D-09 Rattle platform and distribution — resolved.** Build kernels locally only (x86-64
  Linux). Do not publish prebuilt binaries as release assets. Keep optional parity in CI that
  skips when binaries are missing.
- **D-10 Rattle expansion order — resolved.** Pause Rattle expansion for now. Reliability and
  honesty items first. Revisit after the current wave.
- **D-11 README/GitHub presentation scope — resolved.** Keep the current positioning, tagline
  and vocabulary defined at first use. Keep MIT. Keep wiki off, discussions off. No homepage URL
  and no active promotion for now. Custom social preview upload stays a Cayleb step.
- **D-12 Permission-mode guarantees — resolved.** Stolos does not add its own shell gate. Fix
  the misleading copy: Settings and README must say that full access skips file edit approvals,
  and that shell command approval follows the `fx` permission requests and Stolos policy. No
  behaviour change. Implemented as O-12 in B04b (PR #94, merge
  `4f049dd207b34fa5b73a8bd45678d1f2ef3bee26`).
- **D-13 Theme naming — resolved.** Day Press and Night Press are the canonical names. Update
  the Settings UI labels (and any other user-facing "Paper / Night" text) to Day Press / Night
  Press. The look stays the same. Implemented as O-13 in B04b (PR #94, merge
  `4f049dd207b34fa5b73a8bd45678d1f2ef3bee26`).
- **D-14 Public visibility and metadata — resolved.** Repo stays public with issues on. No
  homepage, no discussions, no promotion push now. Keep the current description and topics.
- **D-15 Owner decision rule — resolved 2026-12-20 (owner message, applies from B37 forward).**
  Every decision picks the option that makes it easiest and best for the user to complete any
  task. Each closeout states which option was chosen and why.
- **B21 ProofDetail layering pair — resolved: Option 2; implemented in B21 slice 8 (PR #102,
  merge `75a7571702fc93198deb2d09c44ba396f6c1d985`).** Keep `web/src/ide/ProofDetail.tsx` in
  the screen layer and invert the dependency (pass the proof sheet renderer from `Transcript`
  through `FleetThread` into `FleetCtx`/`TurnProof` or as a prop). Update the component APIs and
  records that name the old edge. No visual or behaviour change. Shipped: required `renderProof`
  prop through `Transcript` -> `FleetThread` -> `FleetCtx` -> `TurnProof`; fleet -> ide imports
  1 -> 0; ProofDetail keeps its screen credit.
- **B21 wider shared server/web layer — resolved.** Keep the neutral `shared/` folder exactly as
  it is. Do not add a wider shared layer now. Only logic that is byte-identical moves there.
- **Below-the-cap dead exports — resolved.** Leave them until a later wave. Not high leverage.

## Items unblocked by these decisions

- B04b (D-12, D-13), B06 (D-07), B07 (D-08), B22 (D-05, D-06) and B21 (ProofDetail Option 2) are done.

## Historical open-decision notes (kept as context before resolution)

- **D-05:** `GLOSSARY.md:20-25` and docs described a Fleet coordinator; delegation was only a
  right-rail label heuristic (`web/src/ide/RightRail.tsx:180-205`).
- **D-06:** Stolos implemented only 3 inbound ACP methods (`server/src/engine-request.ts:221`)
  and silently dropped unknown `session/update` variants (`engine-notifications.ts:81-82`).
- **D-07:** `server/src/method.ts:38-67` read fixed `~/Work/vault/decisions.md` and
  `lessons.md`.
- **D-08:** Login belongs to fx (`server/src/engine-fx.ts:52-66`); no real-fx smoke script.
- **D-09:** Proved kernels are x86-64 Linux only, built locally, `core/build/` ignored (ADR 0009).
- **D-10:** Plan slices in `docs/rattle-backend-plan.md:108-111` were not started.
- **D-11:** B02/B20 presentation, tagline, homepage, license and social-preview questions.
- **D-12:** Settings said "Full access never asks" (`SettingsDialog.tsx:206-208`) while Stolos
  only auto-approved client `fs/write_text_file`.
- **D-13:** UI said "Paper / Night" (`SettingsDialog.tsx:141-145,171`); docs said Day Press /
  Night Press.
- **D-14:** Repo has 0 stars/watchers, issue forms enabled, wiki off, no homepage.
