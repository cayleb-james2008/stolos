# Stolos design context

Short context for design review of Stolos (Fleet IDE), the local-first agent workspace on `fx`.
See [ADR 0011](adr/0011-unslop-quiet-workbench.md) for the quiet workbench direction and
[ADR 0012](adr/0012-design-tooling.md) for the review tooling.

## Product and audience

- **Product:** Stolos / Fleet IDE is a single-window local workbench for running, supervising and
  proving Fleet coding-agent runs on the owner's machine. The daemon serves the React screen on
  loopback and talks to `fx acp`; the proof gate and Rattle policy kernel turn receipts and
  permission choices into honest verdicts.
- **Audience:** Cayleb is the primary owner and is a non-engineer. The screen must make the
  current workspace, the pending approval, what Fleet is doing, and the proof verdict obvious
  without reading source code or logs. It is a working tool, not a marketing page.
- **Reference taste:** the owner's favourite tools are Google Antigravity, Claude Desktop and
  OpenCode Desktop. Take their common restraint, not their pixels: do not invent details of
  those apps; ask the owner for screenshots when a visual decision needs a tie-breaker.

## Colours: Day Press and Night Press

Source of truth is `web/src/tokens.css`, world `data-world="fleet"` (Day Press) and
`[data-theme="dark"]` plus the `prefers-color-scheme: dark` fallback (Night Press). Keep these
values and contrast as recorded; do not add a palette, gradient, glow or wash.

| Role | Token | Day Press (light) | Night Press (dark) |
| --- | --- | --- | --- |
| Canvas | `--canvas` | `#f6f6f4` | `#111214` |
| Board / hover | `--board` | `#efefec` | `#151619` |
| Surface / card | `--surface` | `#ffffff` | `#1a1b1f` |
| Hairline | `--hairline` | `#e2e2de` | `#26282e` |
| Track | `--track` | `#e8e8e4` | `#222429` |
| Raised pill | `--raised` | `#ffffff` | `#2a2c32` |
| Primary text | `--ink` | `#161618` | `#ededef` |
| Secondary text | `--ink-2` | `#4d5054` | `#a8acb3` |
| Placeholder / label | `--ink-3` | `#5d6166` | `#92969f` |
| Icon stroke | `--icon` | `#666a70` | `#878b94` |
| Disabled | `--disabled` | `#b4b6ba` | `#494c55` |
| Accent | `--blue` | `#0d7468` | `#3bc4ad` |
| On accent | `--blue-fg` | `#ffffff` | `#071714` |
| Accent hover | `--blue-hover` | `#0a5f55` | `#53d3bd` |
| Accent soft | `--blue-soft` | `rgba(13, 116, 104, 0.10)` | `rgba(59, 196, 173, 0.14)` |
| Primary action | `--ink-button` / `--ink-button-fg` | `#161618` / `#fafafa` | `#ededef` / `#111214` |
| Success | `--success-foreground` | `#0a6c56` | `#49c998` |
| Warning | `--warning-foreground` | `#855200` | `#e5b156` |
| Destructive | `--destructive-foreground` | `#b82532` | `#f0757e` |
| Info | `--info-foreground` | `#0e677a` | `#6cc0d8` |
| State dots | `--dot-green` / `--dot-red` / `--dot-amber` | `#0d7468` / `#c82838` / `#c27b0a` | `#3bc4ad` / `#e55c67` / `#e5b156` |
| User bubble | `--bubble` / `--bubble-border` | `#ecece8` / `#dcdcd7` | `#202227` / `#2c2e36` |
| Code block | `--code-bg` / `--code-border` | `#f0f0ec` / `#e2e2de` | `#141518` / `#26282e` |

The accent is the only solid colour on a screen; it marks focus rings, active selection, links,
live indicators and state, not decoration. The lowest recorded contrast pairs pass 4.5:1 in both
themes (for example Day Press accent on `#e8e8e4` is 4.60:1, Night Press muted text on `#2a2c32`
is 4.7:1). Render-check must stay green; a UI change must not lower contrast against these values.

## Type, spacing and icons

- **Type:** Geist for text and Geist Mono for figures; body is 14px and nothing a person reads is
  below 12px. Use sentence case. App UI weights are 400 and 500 (600 only for emphasis in prose).
- **Spacing:** 4px unit (`--spacing: 0.25rem`); common steps are 4, 8, 12, 16, 20 and 24px.
  Sidebar rows share a 36px height with a 16px leading icon column. Nest radii: inner surfaces
  use a smaller radius than the outer surface (for example chip/segment 6px, card 9px, dialog
  20px, panel 24px, shell 40px).
- **Icons:** one set, Lucide, at a 1.5px stroke (`web/src/index.css`: `.lucide { stroke-width: 1.5; }`).
  Leading icons are 16px (`size-4`), compact phone icons 14px (`size-3.5`). Do not mix icon sets.
- **Monospace:** only paths, commands, models, counts and proof stamps (with `tabular-nums`).
  Prose, labels and section headers stay sans.

## Motion

All values live in `web/src/tokens.css` and `web/src/motion.ts`; `scripts/motion-source.mjs` fails
literals in screen code. One easing: `cubic-bezier(0.23, 1, 0.32, 1)` (`--ease-house`).

| Token | Value | Use |
| --- | --- | --- |
| `--dur-press` | 150ms | flat control press feedback (`scale(0.97)` on `:active`) |
| `--dur-reveal` | 180ms | hover, tooltip and small popover reveal |
| `--dur-swap` | 200ms | view/panel swaps and drawer/modal transitions |
| `--dur-enter` | 220ms | drawer/modal entrance (opacity plus 4–6px translate) |
| `--dur-sheet` | 220ms | sheet/drawer travel |

- Motion is caused by an action, never ambient decoration: no bounce, no decorative looping
  shimmer or gradient text, no decorative SVG motion. Keyboard-triggered or frequent changes
  are instant. The one live-state exception is `TextShimmer` on the running activity label in
  `ChatHeader`: its `--ink-2`/`--ink` highlight loop stands for live work, never for a title or
  body line.
- **Reduced motion:** `web/src/index.css` cuts all animation/transition durations to 0.01ms,
  animation iterations to 1 and scroll-behavior to auto under `prefers-reduced-motion: reduce`,
  and separately cuts Vaul drawer/overlay animations and transitions. `TextShimmer` also checks
  `useReducedMotion()` in JS and renders plain `--ink-2` text with no gradient or travel. Render-check
  runs two reduced-motion passes and confirms nothing is still moving 50ms after an action.

## Taste rules

1. **One quiet canvas, one main column.** A thin sidebar with flat rows, no nested cards, no
   card-in-card chrome, no visual noise behind the work.
2. **Small, consistent stroke icons and controls that answer.** Every enabled control responds to
   hover, press and focus (`focus-visible` ring); no inert controls, no mixed icon styles.
3. **The composer is the centre of gravity.** Attachments and key hints stay close to the prompt;
   the transcript and proof support it instead of competing with it.
4. **Dense but grouped, never decorated.** Clear headers and flat dividers instead of nested
   panels; no glow, no decorative gradient text (the live `TextShimmer` running label is the
   single exception above), no decorative motion.
5. **Colour and monospace mean something.** Colour only for state and proof (focus, verified,
   needs check, failed, running, waiting); monospace only for paths, commands, models, counts and
   proof stamps.

## Design check baseline

Dev-only check: `npm run design:check` (runs `npx --yes impeccable detect web/src --json`, then
summarises findings; it never changes files and is not a required CI check yet).

- Observed tool: Impeccable `4.13.16` via `npx`, 63 detector rules, no LLM.
- Baseline at 2026-12-20 on `web/src`: **2 findings**, both `overused-font` (warning) on the
  owner-chosen Geist (`web/src/index.css:9`) and Geist Mono (`web/src/index.css:12`) font faces.
  This baseline is accepted for now; the count should only go down, and changing the fonts needs
  an owner decision.
- If `npx` cannot reach the registry or its cache offline, run the written checklist instead:
  critique the changed screen at 390×844 and 1440×900 in light and dark, confirm hover/press/focus
  states, check contrast against the table above, run render-check, and confirm no new primitive
  or component library.
