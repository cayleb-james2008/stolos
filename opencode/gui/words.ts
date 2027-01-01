// Words that Stolos and the panel in OpenCode share, so a thing has one name in both.
import { spoken } from "./spoken.ts"

/** How his answer to a step reaches the agent, before and after his words, and how it is known again when that chat is read.
 *  It comes as the result of that step, so it says who speaks: an agent does not trust a result that says "I". */
const ASKED = "The user was asked whether this step may run, and "
const REFUSED = [ASKED + 'said no: "', '". It has not run.'] as const
/** A yes with something to it. The agent reads that before the step runs, for it may change the step. */
const AGREED = [ASKED + 'answered: "', '". It has not run yet, so that you can read this first. If the step fits that answer, call it again unchanged: it then runs without asking. If it does not fit, change it first.'] as const
/** Neither a yes nor a no. */
const ANSWERED = [ASKED + 'answered neither yes nor no: "', '". It has not run. Answer the user in words or do what they say, then ask for the step again if it is still needed.'] as const

/** What the agent is told when a step does not run as it was asked. `no`: he pressed No, whatever he said with it. */
export function toAgent(words: string, no: boolean): string {
  return (no || spoken(words).says === "no" ? REFUSED : saysYes(words) ? AGREED : ANSWERED).join(words)
}
/** His own words hold a yes, whatever he adds to it. */
export const saysYes = (words: string): boolean => ["yes", "always", "but"].includes(spoken(words).says)

/** His answer in what a step gave back, when it did not run for that; else null. A bare no has no words. */
export function hisAnswer(text: string): { no: boolean; words: string } | null {
  const said = text.replace(/^Error:\s*/, "").replace(/\n\s+at <program>[\s\S]*$/, "").trim()
  for (const told of [REFUSED, AGREED, ANSWERED]) {
    const [start, end] = told
    if (said.startsWith(start)) return { no: told === REFUSED, words: said.slice(start.length, said.includes(end, start.length) ? said.lastIndexOf(end) : undefined).trim() }
  }
  return /^(Permission\.DeclinedError|The user (declined|rejected) this)/i.test(said) ? { no: true, words: "" } : null
}

/** What the main agent does while only its helpers work. */
export const WAITING = "Waiting for helpers"

/** How one thing he asked for stands. Nothing is said about what is done. */
export const STANDS = {
  done: "", working: "working", waits: "waits for you", stopped: "stopped", failed: "stopped with an error", no: "you said no to a step", check: "a check fails",
} as const
export type Stands = keyof typeof STANDS

const WRONG = "Not right: "
/** The same without a "Not right:" he has said nothing behind. */
export function unsaid(text: string): string {
  const now = text.trimEnd()
  return now.endsWith(WRONG.trim()) ? now.slice(0, -WRONG.trim().length).trimEnd() : text
}
/** What the button "Say what is wrong" puts into the message box: behind what stands there already, and once however often
 *  he presses it. */
export function sayWrong(already: string): string {
  const now = already.trimEnd()
  return now.endsWith(WRONG.trim()) ? now + " " : now ? now + "\n" + WRONG : WRONG
}