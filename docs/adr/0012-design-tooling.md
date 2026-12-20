# ADR 0012 — Design tooling and guardrails

- Date: 2026-12-20
- Status: accepted
- Related: [ADR 0011](0011-unslop-quiet-workbench.md), [docs/DESIGN.md](../DESIGN.md)

## Context

The owner asked the factory to work from top design skills and current free UI libraries, with
taste built around his favourite tools (Google Antigravity, Claude Desktop and OpenCode Desktop).
The research brief is `stolos-design-taste.md` (2026-12-20, sources below). Stolos already has a
settled, quiet workbench look from ADR 0011 and PR #54; this decision adds review tooling and a
written design context, not a new visual direction or a UI redesign.

## Decision

Use existing, free and open-source review tools where they help an existing interface, keep one
primitive base and one set of visual primitives, and keep the design check advisory until the
baseline is known and deliberately lowered.

| Tool | Licence / version | Role in the factory |
| --- | --- | --- |
| [Impeccable](https://github.com/pbakaus/impeccable) (`impeccable`) | Apache-2.0; v4.13.16 observed via `npx --yes impeccable` (brief cites v4.13.0); 63 detector rules | Standing design reviewer and deterministic detector: `npx impeccable detect web/src --json` runs without an LLM and reports slop rules. The factory runs it through the dev-only `npm run design:check`; findings are summarised with the recorded baseline. |
| [Hallmark](https://github.com/Nutlope/hallmark) (`sloplint.mjs`) | MIT; v2.0.0 | One-off audit tool already used during the unslop pass (ADR 0011). Not a repo dependency and not installed in CI. |
| [unslop](https://github.com/heydamir/unslop) | CC BY 4.0 | One-off audit checklist already credited in ADR 0011; no runtime or CI dependency. |
| [Vercel web-design-guidelines](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) (rules: [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines)) | MIT (stated in the repo README) | Pre-ship accessibility and interaction review on new or changed screens; a reviewer checklist, not a script gate. |

- **Baseline, not gate:** the initial Impeccable scan on `web/src` reports 2 findings, both
  `overused-font` warnings for Geist (`web/src/index.css:9`) and Geist Mono (`web/src/index.css:12`).
  The fonts are the owner's choice and stay; record the baseline in [DESIGN.md](../DESIGN.md) and
  only let the count go down. `design:check` is a dev script and is not added to required CI
  checks yet.
- **Offline fallback:** `npx impeccable` needs the package in its npm cache or network access on
  first use. If it cannot run, use the written checklist in DESIGN.md: critique the changed screen
  at 390×844 and 1440×900 in light and dark, check hover/press/focus states, compare contrast with
  the recorded tokens, run render-check, and confirm no new library was added.
- **One primitive base:** `@base-ui/react` is the one primitive base (and the shadcn default).
  On 2026-12-20 the last three direct Radix packages were migrated to Base UI and removed from
  `web/package.json`: `@radix-ui/react-collapsible` -> `@base-ui/react/collapsible`,
  `@radix-ui/react-dialog` -> `@base-ui/react/dialog`, and
  `@radix-ui/react-use-controllable-state` -> a local `useControllableState` helper modeled on the
  Base UI controlled-state contract (`web/src/lib/use-controllable-state.ts`). Any `@radix-ui/*`
  packages remaining in the lockfile are transitive dependencies of other libraries, not direct
  dependencies of Stolos. Do not add a second primitive base.
- **One visual kit:** Lucide icons at a 1.5px stroke (`lucide-react`), Motion (`motion`) as the
  only animation library with reduced-motion variants, and the existing Tailwind v4 + tokens.css
  system. No new component library, primitive library or CSS framework without an owner decision.

### Deliberately not adopted

- **Art-direction and theme-generation skills** such as Taste Skill (MIT, v2.6.0) for this repo:
  they are for choosing a new direction for new pages; Stolos has an accepted, settled look, so a
  new theme or palette would fight it. (Taste Skill's README polish benchmark was already used
  for B02; that is different from applying its art direction.)
- **Landing-page motion libraries and effect kits** such as Magic UI, Animate UI and Motion Brew
  (MIT one-file components): their showcase motion and decorative effects would fight the quiet
  workbench. Motion already covers the small action-caused transitions the app uses.
- **More CSS frameworks or component registries** (for example adding another shadcn registry or
  utility layer wholesale): the product has Base UI, Tailwind v4 and local components; adding
  another system increases bundle, styling conflicts and review surface.
  The three direct Radix packages were removed in B24; Base UI is the only direct primitive base.
- **Auto-rewrite/LLM design agents in CI:** Impeccable detect is deterministic and read-only; a
  tool that edits UI automatically or gates merges before a baseline is not used.

## Consequences

- `docs/DESIGN.md` is the design context file for reviewers: product, audience, measured Day Press
  and Night Press tokens, 4px scale, 1.5px Lucide stroke, motion/reduced-motion rules, monospace
  rule and the five taste rules.
- `.factory/QUALITY_STANDARDS.md` requires a design critique for every UI change at 390 and 1440 in
  light and dark, with hover, press and focus states, unchanged contrast, render-check green, and
  no new primitive/component library without an owner decision.
- `npm run design:check` prints the finding count and top findings from Impeccable; it is
  advisory and exits 0 when the scan completes, even with findings. Tool or parse failures exit 1
  and name the fallback checklist.
- The B12 policy label (`Policy: Rattle core · <8 hash>` / `Policy: mirror`) is checked in a
  seeded 390px run; if it wraps the ChatHeader meta row, the smallest phone-only size fix is used.

## Sources

Research brief `stolos-design-taste.md` (2026-12-20) and its sources:

- https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default
- https://uibrik.com/blog/base-ui-vs-radix-shadcn-2026
- https://better-design.com/blog/radix-vs-base-ui-vs-shadcn (18 Dec 2026)
- https://github.com/pbakaus/impeccable
- https://github.com/Nutlope/hallmark
- https://github.com/heydamir/unslop
- https://github.com/vercel-labs/web-design-guidelines
- https://drydock.si/guides/best-design-skills-for-claude-code (25 Oct 2026)
- https://uiarchives.com/blog/best-agent-skills-for-ui-design (11 Nov 2026)
- https://www.kubera-automation.com/blog/ai-slop-ui-skills-codex-claude-code-which-to-install (30 Nov 2026)
- https://mehd.ir/posts/best-shadcn-ui-registries-2026 (4 Dec 2026)
- https://github.com/Leonxlnx/taste-skill
- https://github.com/LeoStehlik/no-slop-ui
- https://github.com/agshinrajabov/no-slop-design
