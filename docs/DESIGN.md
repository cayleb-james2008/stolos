# Screen rules

A chat with one main agent, and the fleet beside it. The owner's picture of it: "the fleet plugin
side bar + main agent coordinator in chat". New parts reuse the components, colours and avatars that
are there. Avatars and the crown are not redrawn.

## Layout

Three parts and no more: projects and runs on the left, the chat on a sheet of its own in the middle,
and one side with six tabs in words: Fleet, Changes, Files, Preview, Terminal, Memory. Cards stand on the
grey page; Files, Preview and Terminal fill the side as one sheet like the chat's. Where the words do not
fit, the tabs are icons of one width with the names as tips. A tab keeps its place whatever is chosen or
counted. One button opens and closes the side, on the same spot in the top right corner: the last thing in
the chat's header, or in the side's tab row.

The side comes by itself when a run has a plan or helpers. Opened by hand it stays, closed by hand it stays
away for that run; the tab he picked stays with it, a run left and opened again shows the tab it had, and a
side on the screen stays through New run. After a click on a tab his words go into the message box, on
Terminal into its command line. Escape in the message box stops the work; Escape inside the side puts the
cursor back into the box and closes nothing. Where the side at its least does not fit beside a 640 px chat
(below 1262 px with the run list shown) it is a sheet over the chat, which Escape closes; below 760 px the
left part is a drawer, and `Ctrl+Shift+B` hides or shows it at any width.

Every column has the same drag handle (`components/ui/ResizeHandle.tsx`): the list, the side, both columns
of Settings and the split in Files. Its strip is at least 12 px wide on the edge he sees, and between two
parts of the window it covers the whole empty room there without lying on a scrollbar or a button
(`columns.css`): a press beside a strip would select text. A double click puts the width back and arrow keys
move it. The run list keeps its width. The chat gives way down to 640 px, then the side down to 360 px, and
dragging an edge moves only what touches it.

Scrollbars are thin, with no arrows or track; the run list shows its own only under the pointer or while
it moves, fades at its lower edge, and brings the open run into view.

The keys are OpenCode's desktop ones where the browser window allows, listed in `app/shortcuts.ts` and
shown in `Ctrl+K`. A key never gives a run the whole computer.

A menu is there in full in the first frame; only its going fades. What he picks shows at once and goes back,
with the reason, if the server refuses it.

The model and its thinking level are one picker: search on top, favourites and recent first, then each
service you are signed in to, one line per model. It is as tall as its content and stands clear of the
message box. A menu that opens upward keeps every choice in its place: a line that only shows sometimes
stands at the top, away from the button. Beside the model a thin ring says how full the memory is, once the engine has said; a click opens a
small card, and only its button sums up.

While it works Stop stands beside Send, and Send never moves or turns into anything else. A question's
choices look like buttons, because one click answers; his own words go into the message box. Settings
opens with the cursor in no field.

A focus ring marks what can be pressed and has no caret. A box he types in looks the same with and
without focus. A dialog or a part that only scrolls never gets a ring; reached by keyboard, it colours
its scrollbar.

## Shown at once, or on demand

| At once | On demand |
| --- | --- |
| Run title and one status word | |
| Your messages and the agent's answer, with what it drew | |
| One line per stretch of work | Its steps, then each diff or output |
| A card waiting for you, with the full command or diff | |
| The result line, the check's line, files changed | Diffs, check output, Undo |
| Who of the crew is working, on one card | Each helper's steps and report, on the Fleet tab |
| "Practising …", quietly, over Settings | The learned rules and their numbers, on the Memory tab |

Starters on an empty run come only from real earlier runs.

## Words on screen

- Status: Working, Needs you, Done, Stopped.
- Modes: Auto, Ask first, Whole computer, each with one line saying what it does.
- Results: Done and checked; Not working yet; Your change is in, this check was already failing
  before it; Changed, not checked yet; Checks pass; Checks fail; Stopped. An answer with no file
  changes and no check gets no card.
- Plain words and sentence case. No emoji, no uppercase labels. Never "turn", "receipt", "gate",
  "policy" or "ACP".

## Look

- Graphite and paper. Colours, radii and type sizes come from `web/src/tokens.css`. Light and dark
  both; Settings offers System, Light and Dark.
- Colour means state: blue is under way, amber waits for you, green is done, red failed. The pixel
  crew and what an agent draws are the only other colour.
- All marks are small squares, like the pixels of the crown. "Under way" is four of them taking turns.
- Every card pads 16 px. No card inside a card.
- Geist for text, Geist Mono for commands, paths and counts. Icons are Lucide at 1.5 px.
- Text is 12 px or more with 4.5:1 contrast. Focus is visible, everything works by keyboard, and
  reduced motion is respected. Touch targets grow on coarse pointers.

## Motion

- Every movement has a cause: you pressed something, something changed while you watched, or work is
  under way. Nothing moves when the app or a run opens.
- In the chat, what is on the screen only ever moves up, and it glides. When something at the end goes,
  its room stays free until the next words fill it. What you open or close stays under the pointer.
- What you do is answered at once. Your message stands in the chat before the server has it, and Stop,
  Undo and Check now say that they were heard. What did not work is taken back and said.
- Keys, and what is done a hundred times a day, do not animate: search, arrow keys on the tabs, the
  pointer over a list, another run.
- One cause, one movement. The only things that repeat are the signs for work under way.
- One set of timings, in `web/src/tokens.css`. The movements are in `web/src/motion.css`; what CSS
  cannot do alone is in `lib/motion.ts` and in `useFollow`, `useFlow`, `useStart` and `useReorder`.
- `translate`, `opacity` and colours change, nothing else. Two exceptions, where the rest has to make
  room: the margin of the side panel, and the height of what unfolds under a line.
- Who asks the computer for less movement gets none. `npm run flows` fails if anything still moves.
## What an agent draws

A fenced `ui` block in a reply holds one JSON object: stats, chart, table, steps, compare, flow, images,
page, choices or form. `ui-html` holds a small drawing of its own, in a sandbox. They take their
colours from the same tokens. A click on a choice or a sent form becomes the next message and leaves
the draft in the message box alone. Only a card of kind `question` may show them: a card with a
command to approve shows plain words, so that a drawing cannot mislead.

## How it is checked

- `npm run test:web`: the reducer, the pieces and the fixtures in `web/fixtures/`.
- `npm run shots`: every scene at 1440x900, 1100x800 and 390x844, light and dark. It fails on
  console errors, sideways scroll, unnamed controls, small text and low contrast
  (`web/scripts/page-checks.mjs`). Look at the pictures too.
- `node web/scripts/pieces-gallery.mjs`: every piece an agent can draw, with good and broken data.
- `npm run flows`: uses the built screen like a person, and times a very long run.
- `npm run e2e`: one job through the real server with a stand-in for `fx`.