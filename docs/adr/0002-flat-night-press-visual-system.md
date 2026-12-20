# ADR 0002 — Flat Night Press / Day Press visual system

- Date: 2026-12-18
- Status: accepted; palette amended by ADR 0010 (Kairos, 2026-12-19) and superseded by ADR 0011 (quiet workbench, 2026-12-19)

## Context

The first two UI passes were glossy/glassy with backdrop blur, glow rings, gradient button fills
and layered panels. The owner's reaction to that direction (2026-12-18): "the UI is kinda
glossy/glassy… that artificial shine is ugly as fuck… not terrible." He asked for the classic
Agent IDE layout — left sidebar (sessions/projects/menu), center chat, right telemetry — kept the
color scheme, and asked to run the `unslop` skill over the screen.

## Decision

- **Shape**: three columns. Left: brand, projects, New run, sessions with live status dots and a
  gliding active marker, then Command palette, Record a lesson, Settings, and fx/gate footer.
  Center: run header with verdict stamp, transcript and composer. Right: Context (ring + dot
  matrix), Proof, Fleet method, Skills. Phones: top bar + sessions sheet; the right rail hides.
- **Surfaces**: no glass, blur, glows or shadows on controls. Flat token fills on one neutral
  ramp (`canvas`, `board`, `surface`, `track`) with a single `hairline`. Primary action uses the
  monochrome ink pair; ember `--blue` is the one accent for selection, focus and live markers;
  emerald/amber/red are reserved for proof and status data.
- **Type**: system sans + mono for paths, models and ticks. No display-serif accents or gradient
  text. The only richness is in data — the pixel crown mark, the proof stamp, the context dot
  matrix and the diff preview.
- **Themes**: Dark "Night Press" (graphite #0c0c0d canvas, ember #ff8a5c accent) and Light "Day
  Press" (warm paper #f4f3ef canvas, ember #b23a0a accent). Default follows the system; the
  Settings dialog switches System / Day Press / Night Press. Palette values live in `web/src/tokens.css`.

## Consequences

- House gates stay green: spacing/edges, 12px minimum type, 4.5:1 contrast, visible focus rings,
  reduced motion, role coverage.
- The `unslop` pass (Damir Sokolovsky, CC BY 4.0) removed leftover glass/glow utilities, display
  fonts and decorative dividers; future UI additions should keep to the flat system above.


## Amendment (2026-12-19) — Kairos skin

The owner asked Stolos to take the look of his Kairos dashboard while keeping the working IDE
layout and the flat rules in this ADR. ADR 0010 records the change: the three-column shape,
flat cards and honest themes stay; Night Press becomes a near-black blue canvas with a faint
token grid and neon mint/cyan + hot pink signals; restrained neon glow is allowed on data dots,
rings, curved lines and proof stamps; and sections use tiny uppercase monospace labels,
compact thin-border cards, pills, sparklines, dot grids, rings and radar/arc motifs. The
original "no glow" wording applies to glassy/glossy controls and text gradients, not to these
tokenised data accents.

## Amendment (2026-12-19) — Quiet workbench (ADR 0011)

[ADR 0011](0011-unslop-quiet-workbench.md) supersedes ADR 0010: the Kairos grid, ambient washes,
glows, uppercase mono labels, and decorative SVGs are removed in favour of neutral Day Press paper
and Night Press graphite surfaces, monochrome ink primary buttons, and one restrained teal accent.
