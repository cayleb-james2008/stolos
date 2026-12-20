# Role coverage

| Library | Need of this product | Part used and its file | If "no need here": why |
| --- | --- | --- | --- |
| Motion Primitives | A live-work label while the agent runs and proof/files/search/changes sheets that can grow out of their triggers | Text Shimmer (components/ui/text-shimmer.tsx) for the running activity line in ChatHeader; Morphing Dialog (components/ui/morphing-dialog.tsx) via FocusSheet for the proof, turn-proof, files, run search and changes/restore sheets on desktop (the sessions sheet is phone-only and uses Vaul) | |
| COSS UI | Every button, textarea, input, keyboard chip, tab, segmented control and dialog in the workbench and settings | Button, Textarea, Input, Kbd, Badge, Tabs, Segmented Control (components/ui/*) | |
| Cult UI | Showing the raw proof receipt without hand-wired disclosure | Expandable (components/ui/expandable.tsx) for the raw receipt in the proof sheet | |
| Kibo UI | Status pills for run state, approvals and each tool step | Pill (components/kibo-ui/pill/index.tsx) in ChatHeader, PermissionCard and the AI Elements tool card | |
| Tremor | Context-window usage ring and dot matrix in the right rail | Progress Circle (components/ProgressCircle/ProgressCircle.tsx) in RightRail | |
| Vaul | The proof, turn-proof, files, run search, changes/restore and sessions sheets as bottom drawers on phones | Drawer via FocusSheet (chrome/FocusSheet.tsx) on narrow screens | |
| Sonner | Confirming workspace changes, run creation, copies and recorded lessons | toast and Toaster (sonner) in App and ProofDetail | |
| Motion | The active-session marker gliding between rows in the left sidebar | layoutId glide on a motion span in Sidebar.tsx with the shared motion presets | |

## Added for the agent chat

- **@assistant-ui/react** 0.15.42 (MIT) — `useExternalStoreRuntime` plus `Thread`, `Message`,
  `Composer` primitives in `src/components/fleet/FleetThread.tsx` and `src/ide/Composer.tsx`
  drive the center conversation from Fleet's external store.
- **AI Elements** (vercel/ai-elements, Apache-2.0; adapted in `src/components/ai-elements/`) —
  Reasoning, Tool, Task, Confirmation, Shimmer and Loader render agent thinking, tool cards,
  the right-rail method steps, permission prompts and in-flight labels with Fleet tokens.
