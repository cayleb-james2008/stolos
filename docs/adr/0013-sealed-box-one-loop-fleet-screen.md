# ADR 0013: A sealed box, one turn loop and the Fleet screen

- Date: 2026-12-21
- Status: accepted
- Replaces: see the status lines of ADRs 0001 to 0005 and 0007 to 0012

## Context

Real use of version 0.10.0 showed that the safety and proof design did not work.

- Auto mode stopped to ask about harmless listings. Most stops in a replay of ten old fixes were
  for running the project's own tests; there were 35 stops in all.
- Correct work was called unverified: six runs that were right or partly right ended
  inconclusive.
- "Verified" was not trustworthy: of the three runs called verified, two were wrong.
- About 2,250 lines tried to guess from the text of a shell command what it would do. The proof
  was built from timestamps and text.
- The screen showed the machinery: context slots, policy hashes, method steps, two proof boxes.

## Decision

- **Stop guessing.** The agent runs in a box (bubblewrap and pasta) where the project is the one
  project it can write. In Auto nothing inside asks. What has to happen outside is asked for as
  one exact command.
- **Look at what changed.** A private shadow git records the files before and after each turn.
  Diffs, undo and the proof all come from those trees.
- **One turn loop.** Work, a check on exactly the final files, the same check on the old files if
  it fails. Repairs are bounded, and the person sees one turn with one result. A separate reviewer
  and a last look by the agent itself were both tried on real tasks; neither fixed a wrong result
  and both cost time, so a turn ends with the check on the final files, and with the old tests
  (tests from before that the agent rewrote are put back as they were and run against the new code).
- **A small core.** One Rattle program maps facts to a result word and checks that an approved
  command has an unused yes. It never reads shell text.
- **The Fleet screen.** Projects and runs, the chat with the main agent, and the Fleet side panel
  with Progress, Team and Harness. Detail opens on demand.

Removed: approval tiers and turn grants, the done contract, receipts, the shell classifier and
read-only list, the two earlier Rattle kernels and the two earlier visual systems.

## Costs

- The box needs Linux, bubblewrap, passt and user namespaces. Without them Auto has to ask.
- Work that needs the host, such as a local app or a push, needs a card.
- Hidden secret files can make a project's tests fail inside the box.
- Stolos may run a check the agent already ran.

## Not solved

- A passing check is only as good as the tests.
- The box has internet access, and on a ChatGPT run its throwaway copy of `~/.fx` includes the
  ChatGPT sign-in. A hostile instruction in a project could use both.
- If the daemon dies in the middle of a turn, the turn does not go on by itself; the next start lists what changed and Undo takes it back.
- Read-only folders are still readable. The secret list goes by file names.
- "Check now" does not run the old files, so it cannot tell an old failure from a new one.
- The replay that found the failures has not been repeated here as proof that they are gone.
