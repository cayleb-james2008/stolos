# Role coverage

| Library | Need of this product | Part used and its file | If "no need here": why |
| --- | --- | --- | --- |
| Motion Primitives | A live-work label and the proof sheet growing out of its ticket | Text Shimmer (components/ui/text-shimmer.tsx) in the proof band activity; Morphing Dialog via FocusSheet for the proof sheet | |
| COSS UI | Every button, textarea, input, keyboard chip, tab, segmented control and dialog in the workbench and settings | Button, Textarea, Input, Kbd, Tabs, Segmented Control, Dialog (components/ui/*) | |
| Cult UI | Showing thinking and raw tool payloads without hand-wired disclosures | Expandable (components/ui/expandable.tsx) for thoughts and each tool card's raw input and output | |
| Kibo UI | Status pills for the run state, approvals and each tool step | Pill (components/kibo-ui/pill/index.tsx) | |
| Tremor | Context-window usage ring in the proof band | Progress Circle (components/ProgressCircle/ProgressCircle.tsx) | |
| Vaul | The proof sheet and runs list as a bottom drawer on phones | Drawer via FocusSheet (chrome/FocusSheet.tsx) on narrow screens | |
| Sonner | Confirming workspace changes, run creation, copies and recorded lessons | toast and Toaster (sonner) | |
| Motion | The active-run marker gliding between runs in the run list | layoutId glide on a motion span (ide/RunList.tsx) with the shared motion presets | |
