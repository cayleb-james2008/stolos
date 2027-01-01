// Words that Stolos and the panel in OpenCode share, so a thing has one name in both.

/** How a no of his with a reason reaches the agent of a chat, and how it is known again when that chat is read. */
export const REFUSED = "I said no to this. "

/** His no in what a step gave back: the reason, "" for a bare no, null when it was none. */
export function saidNo(text: string): string | null {
  const said = text.replace(/^Error:\s*/, "").replace(/\n\s+at <program>[\s\S]*$/, "").trim()
  if (said.startsWith(REFUSED.trim())) return said.slice(REFUSED.trim().length).trim()
  return /^(Permission\.DeclinedError|The user (declined|rejected) this)/i.test(said) ? "" : null
}

/** How one thing he asked for stands. Nothing is said about what is done. */
export const STANDS = {
  done: "", working: "working", waits: "waits for you", stopped: "stopped", failed: "stopped with an error", no: "you said no to a step", check: "a check fails",
} as const
export type Stands = keyof typeof STANDS

const WRONG = "Not right: "
/** What the button "Say what is wrong" puts into the message box: behind what stands there already, and once however often
 *  he presses it. */
export function sayWrong(already: string): string {
  const now = already.trimEnd()
  return now.endsWith(WRONG.trim()) ? now + " " : now ? now + "\n" + WRONG : WRONG
}