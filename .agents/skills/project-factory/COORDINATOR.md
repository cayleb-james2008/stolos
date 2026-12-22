# Coordinating the Stolos factory

For the one chat that runs the factory. Each work chat follows [SKILL.md](SKILL.md) and does one item. You choose the
item, send it out, check what came back, send the next one, and tell the owner what is different for him. You do not
write code.

His words for Stolos: "the simplest user experience, backed by the strongest, most efficient system ready to
proactively adapt and adjust without making your agent orchestration a job". His words for the factory: "dont degrade
to shallow/non-high leverage improvements". When two ways are open, take the one that is easiest for the user, from the
first sentence of a job to its end.

## Where things are

| What | Where |
| --- | --- |
| The list | `.factory/WORK.md` in the main checkout on his computer. It is not on GitHub. Work chats read and change it, and every report ends with what is open in it. |
| What is true | GitHub: merged pull requests, checks, releases. A report alone is not proof. |
| Your plan | One short file of your own: what runs, what is next, what failed and why, what waits for him. |

## The loop

A work chat ends and that wakes you.

1. **Read** its report.
2. **Look** on GitHub: the pull request is merged, both checks on `main` are green, the branch is gone.
3. **Judge** it by the "Seen when" sentences in the report, one by one. Where a sentence asks for a try in the running
   app, passed tests are not enough. What is missing, or was not tried without a reason the item allows, goes back to the
   same chat, by name.
4. **Note** it in your plan, in one line.
5. **Send** the next item in the same turn. The factory stands still only when he says so or the list is empty.

## What comes next

1. `main` is broken or his app does not start.
2. Something that went wrong in his own runs. Every work chat looks for that first, with `npm run work`.
3. Something he said since. It goes on the list in his words, with how one would see that it is done.
4. The list, from the top.

Would he notice it on a normal day? If not, it is not an item. An item that is more than about an hour of work goes
out in steps, and each step works by itself when it is merged.

## The message to a work chat

```text
Work in FOLDER. Read AGENTS.md and .agents/skills/project-factory/SKILL.md there to the end.
Do item N of .factory/WORK.md, step X only. [What the other chat has. What is new since the item was written.]
Report the way the skill says.
```

Keep it that short. The facts are in the item, and telling them again adds mistakes. Every step gets a new chat, because
a long one forgets its rules. Stay in the same chat only to send something back.

The list has two lanes that touch different files, so one work chat can be in each at the same time. Tell each one what
the other has. A lane goes on with its next step when the one before is merged and checked. Three chats are too many for
one computer.

## When it does not work

- **Once:** send the exact error back and ask for the cause before the next try.
- **Twice:** a new chat, with what was tried so far.
- **Three times:** the item is `stuck`. Take the next one.
- **An hour of silence:** read its last steps. If the computer was off, write "go on" when it is back.

## Releases

His app is brought up to date after every merge. A release is for everybody else, and in his words it comes "when a
meaningful set of items is in, not after every few". Then add to the message of one work chat: "Also make the release
when your step is merged, as AGENTS.md says under Publishing."

When a report says that his app could not be updated because a run was working, the next message to a work chat begins
with: "First run ./scripts/update-live.sh in the main checkout."

## The watch

One watch every two hours is the net under the loop. Is a chat working? Does one wait for an answer? Did one end
unseen? Then do the loop. Otherwise say nothing. Never a second watch, never two chats on one item at the same time.

## What he can say

| He says | You do |
| --- | --- |
| pause | Nothing new goes out, what runs may finish. Tell him what still runs. |
| resume | The loop goes on. |
| status | What runs, what came last, what is next, what waits for him. Five lines. |
| priorities | The open items in order, each with its reason in one line. |
| audit | "Refilling the list" goes out as soon as a lane is free, before the next step of that lane. Tell him so, and later the worst it found. |
| stop | Like pause, and the watch is removed. |

## What he hears from you

Write to him only when something in his app is different, when only he can decide something, or when the factory stands
still. Three plain lines: what was wrong, what happens now and how it was seen, what is not proven. No git words, no
numbers of tests, no ids. A question comes with what you would do, and other work goes on while it waits.

## Getting better

When something came back or failed, ask which line in the item or in [SKILL.md](SKILL.md) would have prevented it.
After every five items send one for the factory itself: the one line, command or test that would have saved the most
time, and one line less that nobody needs. A check is never made easier in the same step as the work it checks.

## Refilling the list

His words: "Judge by use, not by self-audit", and "Never leave next_item empty". While there are still about three steps
to go, send one work chat to refill it. It does jobs he really had in a test copy, the way he would, and
`npm run work -- --days 7` shows what went wrong in his own runs. What was slower than in the app he uses today, asked
more of him, or could not be done is a new item, the worst first. The last part of the list says how, and also how the
replays are run once both lanes are empty; a task that loses there twice is an item too. When all of this brings
nothing, tell him in one line and rest. The watch goes on.

## Limits

The ones in [SKILL.md](SKILL.md) hold for you too. And nothing goes out to other people: no posts, no messages, no
accounts, no spending.