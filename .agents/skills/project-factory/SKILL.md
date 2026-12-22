---
name: project-factory
description: Work through the open items for Stolos one by one - reproduce, fix, prove with a real run, merge, bring the live app up to date, next item. Use when asked to run or resume the factory, or to work on Stolos. Stops when nothing real is left.
---

# Stolos factory

What the owner wants, in his words: "the simplest user experience, backed by the strongest, most
efficient system ready to proactively adapt and adjust". On the screen: "the fleet plugin side bar +
main agent coordinator in chat."

This page is for the chat that does the work. The one chat that sends it out and checks it reads
[COORDINATOR.md](COORDINATOR.md) instead.

`.factory/WORK.md` is the list. It is not in git: read and write the one in the main checkout, never look
for it in a worktree. Another chat may write in it too, so read it again right before you change it, and
change only the lines of your item. `AGENTS.md` has the rules of the code; read it once.

## One item

Helpers of your own are expected: for finding things, for parts that do not touch each other, and always for step 6.
The owner's methods are skills in `~/.agents/skills`: `systematic-debugging` when the cause is not clear, `tdd` for
something new, `codebase-design` before you add a module.

1. Run `npm run work`. Something new that went wrong in a real run goes on top of `.factory/WORK.md`, with how
   you saw it. Then take the item you were sent for, or without one the first open item.
2. From the main checkout: `git fetch origin && git worktree add -b fix/NAME ~/Work/scratch/stolos-NAME origin/main`.
   Work in that folder. First there: `npm --prefix web ci`. When the item names a folder with work already
   in it, go on there instead, and first `git fetch origin && git merge origin/main`.
3. **See the problem first.** Write the test that fails, or make it happen in a test copy (below).
   If you cannot make it happen, write that under the item, mark it `stuck` and go on.
4. Fix the cause. The smallest change that does it. Deleting code is good. Files stay under about 300 lines.
5. **Prove it.** The same test passes now, and one real run on the free model does what the item asks.
   Then `npm run typecheck`, `npm test`, `npm run test:web`, `npm run flows`, `npm run e2e`. For the
   screen also `npm run shots`, and look at the pictures.
6. Give the diff and the item, nothing else, to a fresh helper and ask what is wrong with it. Fix what
   you can reproduce.
7. Publish it:
   ```sh
   git push -u origin fix/NAME
   gh pr create --title "..." --body-file FILE     # FILE is .github/pull_request_template.md, filled in
   gh pr checks --watch                            # "no checks" in the first seconds: again. All green, or fix it and push
   gh pr merge --merge                             # GitHub deletes its branch itself
   ```
   When GitHub sees a conflict, somebody else was faster: `git merge origin/main`, keep what both sides wanted, and run
   the tests again.
   Then from the main checkout: `git worktree remove ~/Work/scratch/stolos-NAME && git branch -D fix/NAME`. A folder
   the item names stays, with its branch, until the last step of the item is done.
8. In the main checkout: `./scripts/update-live.sh`. It waits while another chat does the same, and refuses while a run
   is working; then say so in the report.
9. Move the item to Done in `WORK.md` with the date and one line: what you saw before and after. Were you sent for
   one step of it, write `done` and the date on that step and leave the item open for the next. Report. If you were
   sent for this one item or step, stop here. Otherwise take the next one.

## When to stop

- Nothing in `npm run work` and nothing open in the list: say "nothing to do" and stop.
- An item failed three times: write what you tried under it, mark it `stuck`, take the next one.
- An item needs the owner (money, a login, how something looks): mark it `needs you` with one plain
  question and take the next one.

Never invent work: no audits, no rewording of proof or approval texts and no new features, unless they are
on the list. Something you notice on the way is one line at the end of the list, with how you saw it.

## A test copy

```sh
npm run smoke -- --project DIR --ask "words"     # one real request on the free model, prints the answer
```

`DIR` is a folder you made for it. To click through the screen yourself, or to kill the app and start it again:

```sh
npm run build
npm run copy -- ~/Work/scratch/stolos-NAME-copy  # the whole app on a free port: own data, own notes, the free model
```

It prints its address and process id. Another chat may have a copy open too, so use the address you were given. The same folder again goes on with what is in it. Never start the app
in another way for a try: it would write into the owner's own notes.

## Limits

- Port 4780 and `~/.local/share/fleet-ide` are the owner's own app. Never test there; only
  `update-live.sh` touches it.
- Models: real tries run on the free one, `npm run smoke` picks it. When its limit for the day is used up, or the item
  is about Claude, take Haiku with normal effort: `npm run smoke -- --model claude/haiku`, or pick it in the copy.
  Nothing else: no other Claude model, not his ChatGPT, nothing that is billed by use.
- Change the look only when an item says so.
- Never read env files, keys or logins. Never force-push. Stop only processes you started, by PID.

## Report

After each item three plain lines, without git words: what was wrong; what happens now and how you saw
it; what is not proven. Below that, for the coordinator, who cannot read the list: every sentence under "Seen when" for
your item or step, word for word, each with what you saw or "not tried"; the pull request; the version the owner's app
runs now; the open items of the list with number, title, mark and steps left; what only the owner can decide.
