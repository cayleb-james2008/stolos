# ADR 0011 — Quiet workbench visual system (full unslop)

- Date: 2026-12-19
- Status: accepted (supersedes ADR 0010; amends ADR 0002's palette)

## Context

After running with the Kairos skin (ADR 0010), the owner requested `/unslop` on Stolos and chose
the full unslop direction: drop the glows, faint background grid, ambient pink/cyan radial washes,
tracked uppercase monospace labels, neon mint primary buttons, and decorative SVGs (`SignalSparkline`,
`KairosSignalField`, `KairosArcAccent`).

Credit: the unslop method follows Damir Sokolovsky's `unslop` skill (@heydamir, CC BY 4.0).

## Direction

- **Product.** Local-first desktop IDE for running, supervising, and proving Fleet coding-agent
  runs on your own machine.
- **Character.** Measured, quiet, exact.
- **World.** Bench instrument and drafting desk: neutral graphite in Night Press and neutral paper
  in Day Press, so workspace code, diffs, and verification proof carry the color instead of the
  chrome.
- **Moments.** The proof verdict and receipt (backed by real edit/check counts and commands) and
  the 96-slot context matrix with progress ring in the telemetry rail.
- **Signature.** The pixel crown mark and flat monospace proof stamp (`VERIFIED`, `NEEDS CHECK`,
  `FAILED`), backed by the Rattle proof gate.

## Decision

- **Neutral ramps with one restrained accent.** In `web/src/tokens.css`, `:root[data-world="fleet"]`
  uses neutral paper (`#f6f6f4` canvas, `#efefec` board, `#ffffff` surface, `#e2e2de` hairline)
  and Night Press (`[data-theme="dark"]` plus `prefers-color-scheme: dark` fallback) uses neutral
  graphite (`#111214` canvas, `#151619` board, `#1a1b1f` surface, `#26282e` hairline, `#2a2c32`
  raised). Primary buttons use the monochrome ink pair (`#161618` / `#fafafa` light, `#ededef` /
  `#111214` dark). One restrained teal accent (`#0d7468` light, `#3bc4ad` dark) marks focus rings,
  selection, links, and active context slots. All text/surface and badge pairs meet 4.5:1 contrast
  (lowest dark muted `#92969f` on `#2a2c32` is 4.7:1; lowest light accent `#0d7468` on `#e8e8e4`
  is 4.60:1).
- **No glows, grid, washes, or decorative SVGs.** Deleted `web/src/ide/KairosVisuals.tsx`, removed
  `--signal-*`, `--signal-glow-*`, `--grid-*`, and `--ambient-*` tokens, and deleted `.kairos-*`,
  `.tone-raised`, and `.hover-lift` from `web/src/index.css`. Proof stamps use flat semantic border
  and pill surface tokens with no `box-shadow`. Sparkle icons are removed from the composer and
  empty-channel suggestions.
- **Quiet typography and spacing.** Sentence-case labels in Geist sans (no tracked uppercase mono
  eyebrows); `font-mono` with `tabular-nums` reserved for paths, models, commands, counts, and the
  verdict stamp. Sidebar rows share a 36px height (`h-9`) with a 16px leading icon column, 4px
  scale spacing, nested control/card radii (`rounded-md` inside `rounded-xl`), and unified 1.5px
  Lucide strokes. Card-in-card nesting is removed from the right-rail Proof section.
- **File size.** Extracted the six lazy dialogs from `AppScreen.tsx` into `web/src/ide/AppDialogs.tsx`
  to keep every modified screen module at or under 300 lines.

## Consequences

- `web/src/tokens.css` stays the single color source, `web/src/motion.ts` stays the single motion
  source, and flat `--scrim` overlays stay unchanged.
- `unslop-anything` findings drop from 37 to 13 (zero noticeable findings in screen files);
  `sloplint` drops from 12 FAIL / 10 REFLEX / 7 WARN to 3 FAIL / 0 REFLEX / 0 WARN (remaining items
  are upstream library primitives and the optional Hallmark stamp).
- ADR 0010 is preserved as history with a superseded notice; ADR 0002 notes this amendment.
- Existing `e2e`, `render-check`, `roles`, and `JOB.md` first-fold contracts remain intact.
