# ADR 0010 — Kairos visual system

- Date: 2026-12-19
- Status: superseded by ADR 0011 (quiet workbench full unslop, 2026-12-19)

## Context

The owner asked Stolos to feel made by the same hand as his Kairos dashboard: near-black
background with a faint grid and tiny labels, glowing neon green/cyan and hot pink/red accents,
thin curved lines and dotted arcs, soft glow dots, small uppercase monospace headers, compact
dark rounded cards with thin borders, pill status chips, radar diagrams, sparklines, gauges and
small round progress rings. Stolos must stay a working agent app with the same layout logic,
behaviours and control density as Claude Desktop, OpenCode or ChatGPT, while keeping honest
light and dark themes and the reduced-motion rule.

## Decision

- **Extend tokens, don't replace them.** `web/src/tokens.css` keeps every existing token name
  and adds Kairos signal tokens (`--signal-green`, `--signal-cyan`, `--signal-pink`,
  `--signal-amber`), glow tokens, grid/ambient tokens and `--bubble-border`, with values for the
  fleet light theme, the fleet dark theme and the `prefers-color-scheme: dark` fallback, plus
  Tailwind `@theme` mappings (`signal-*`, `bubble-border`). Components still never hardcode
  colours.
- **Night Press** becomes near-black Kairos blue (`#05080f` canvas, `#080d17` board, `#0c1421`
  surface, thin blue hairlines) with neon mint/cyan for live/selection/proof/primary actions and
  hot pink for alert/negative states. **Day Press** becomes cool paper with the same signal
  accents at readable contrast. Both stay real light/dark themes; no dark-only tricks.
- **Flat surfaces plus restrained data glow.** No glass, blur, gradient button fills, gradient
  text or hardcoded overlay colours; overlays keep the flat `--scrim` token. Tokenised glow
  (`box-shadow`/`drop-shadow`) is allowed only on data dots, rings, sparklines, arcs and proof
  stamps, never behind body text. The faint grid is a decorative, `aria-hidden`, pointer-events-
  none layer behind the shell rendered from token gradients (`.kairos-grid`).
- **Kairos primitives.** Shared CSS classes live in `web/src/index.css`: `.kairos-label`
  (uppercase mono 12px labels), `.kairos-card` / `.kairos-card-soft` (compact 12px-radius
  thin-border cards), signal dot/glow/ring helpers and `.kairos-arc`. Static SVG data visuals
  live in `web/src/ide/KairosVisuals.tsx` (`SignalSparkline`, `KairosSignalField`) using current
  data and tokens, with no new library dependency or motion beyond the existing reduced-motion
  rules.
- **Applied to the working shell**: Sidebar and TopBar (mono brand/labels, glowing live dots,
  pill Sessions trigger), StartPlate (signal kicker, radar/arc field, card), ChatHeader/Marks
  (Kairos proof card, pill proof stamp), RightRail (ring glow, dot matrix, real-activity
  sparkline, pill skill chips, compact cards), Composer/tool cards and the progress ring.
  Layout, aria labels, test ids and copy that the e2e/render checks depend on stay intact.

## Consequences

- The look matches the Kairos reference while preserving the classic IDE layout and all existing
  controls.
- House gates stay green: render-check product pass at 1440/390 light+dark + reduced motion
  (contrast, S1-S7 spacing, first-fold job answers), role coverage, e2e 37/37.
- Docs that describe the old ember/warm-paper palette or "no glow" rule now point here; ADR 0002
  keeps its original record and gains an amendment section.
- Future component work uses the Kairos classes/tokens and must not add un-tokenised glow,
  blur, glass, gradient text or hardcoded colours.

## Superseded (2026-12-19)

Superseded by [ADR 0011](0011-unslop-quiet-workbench.md), which removes the Kairos grid, ambient
washes, glows, uppercase mono labels, and decorative SVGs in favour of neutral graphite/paper
surfaces, monochrome ink primary actions, and one restrained teal accent.
