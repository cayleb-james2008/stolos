# Owner decisions (open)

Only Cayleb decides these. The factory records them and does not resolve them. Items marked
"standing" are current owner decisions preserved as-is and not to be changed without a new
explicit owner message.

## Standing decisions to preserve

- **D-01 Live daemon `:4780`.** The running owner daemon stays as-is (left on v0.1.1); do not
  restart or rebuild it as part of factory work. Tests use isolated free ports.
- **D-02 In-app git commit/status workflow.** Leave the existing in-app git commit/status flow
  alone; it is the owner's design.
- **D-03 Old demo run data.** Do not delete or migrate the old demo run data.
- **D-04 Kairos visual look.** Keep the Kairos look unless the owner asks to change it.

## Open decisions raised by audit and records

- **D-05 Fleet coordinator / delegation scope.** `GLOSSARY.md:20-25` and docs describe a Fleet
  coordinator; today delegation is only a right-rail label heuristic (`web/src/ide/RightRail.tsx:180-205`).
  Decide: build delegation, or narrow the glossary and right-rail copy to solo runs for now.
- **D-06 ACP coverage scope.** Stolos implements only 3 inbound ACP methods
  (`server/src/engine-request.ts:221`) and silently drops unknown `session/update` variants
  (`engine-notifications.ts:81-82`). Decide whether broader ACP support is planned or intentionally
  out of scope; if out of scope, unknown updates should still surface a notice (code can do that
  after decision).
- **D-07 Vault memory path.** `server/src/method.ts:38-67` reads fixed `~/Work/vault/decisions.md`
  and `lessons.md`. Decide: keep the fixed local path (document it as a local requirement), make
  it configurable per workspace/global setting, or remove vault injection from Stolos.
- **D-08 Real `fx` login probing and smoke tests.** Login belongs to fx
  (`server/src/engine-fx.ts:52-66`). Decide whether Stolos should probe login before a run and
  whether to add an optional local real-fx smoke script (no CI dependency).
- **D-09 Rattle platform and distribution.** Proved kernels are x86-64 Linux only, built locally
  with bootstrapped Rattle tooling and not committed (`core/build/` ignored, ADR 0009). Decide
  whether to publish prebuilt proved binaries as release assets, build only locally, or drop
  optional parity in CI.
- **D-10 Rattle expansion order.** Plan slices (secret-path, check-tool, image bounds,
  receipt/recovery, compaction/diff/search, shell classifier, coordinator) are not started
  (`docs/rattle-backend-plan.md:108-111`). Decide the next slice, or pause Rattle expansion in
  favour of UI/reliability items.
- **D-11 README/GitHub presentation scope.** The queued item (B02) and GitHub hygiene (B20) need
  decisions on: product tagline/positioning, how much of the Fleet/Method vocabulary to keep vs
  define vs drop, homepage URL, and whether a license change or social preview branding is wanted.
  Owner decided the wiki stays off; confirmed `has_wiki: false` on 2026-12-20. The custom social
  preview from `docs/images/social-preview.png` still needs the owner to upload it in GitHub
  settings.
- **D-12 Permission-mode guarantees.** Settings says "Full access never asks"
  (`SettingsDialog.tsx:206-208`) and README implies Stolos gates shell commands
  (`README.md:44-46`), while Stolos only auto-approves client `fs/write_text_file` in auto/full
  access (`engine-request.ts:133-137`) and defers shell approval to fx permission requests.
  Decide whether Stolos should enforce shell gating itself or document the delegation.
- **D-13 Theme naming.** UI says "Paper / Night" (`SettingsDialog.tsx:141-145,171`); docs and ADR
  0010 say "Day Press / Night Press". Decide which names are canonical, including whether to
  rename the UI or the docs (Kairos look untouched either way).
- **D-14 Public visibility and repository metadata.** Repo currently has 0 stars/watchers, issue
  forms enabled, wiki off, no homepage. Decide whether to actively promote it, set a homepage,
  and enable discussions. Custom social preview upload remains an owner step.
