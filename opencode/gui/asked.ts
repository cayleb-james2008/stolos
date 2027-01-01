// What he asked for in a chat, newest first, and how each of it stands. Stolos and the panel in OpenCode both use this, so
// they say the same.
import { failing, type Ran } from "./checks.ts"
import { headline } from "./parse.ts"
import { spoken } from "./spoken.ts"
import type { Stands } from "./words.ts"

export type Said = { id: string; text: string; at: number }
/** An end of work, and how it ended: OpenCode's own words for it. */
export type End = { at: number; outcome: string }
export type Asked = { id: string; text: string; stands: Stands }

/** "1 of 2 done". Where he said no to a step the work is over, and whether the rest is what he wanted only he can say: that one
 *  counts as neither. */
export function counted(asked: { stands: Stands }[]): string {
  const told = asked.filter((a) => a.stands !== "no")
  return told.length ? `${told.filter((a) => a.stands === "done").length} of ${told.length} done` : ""
}

/** "Yes", "continue" and the like are not a request of their own: they belong to the one before. */
const request = (text: string): boolean => {
  const { says, more } = spoken(text)
  return Boolean(more) || says === "other"
}
/** With these he takes up what was stopped or broke off before, whatever else he says. */
const AGAIN = /\b(go on|keep( on)? going|carry on|continue|resume|after all|(try|do) ((it|that|this) )?again|(pick|take) (it|that|this)( back)? up|finish (it|that|this|them|up|what|the))\b/i
const CUT = new Set<Stands>(["stopped", "failed"])
const flat = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

/** `said` and `ends` come newest first. `noes` are the times he said no to a step. */
export function askedFor(said: Said[], ends: End[], now: { works: boolean; waits: boolean; checks: Ran[]; noes: number[] }): Asked[] {
  const asked = said.filter((m) => request(m.text)), fails = failing(now.checks, ends)
  const out: Asked[] = []
  /** The one before it in time was cut off, and this one takes it up again. */
  let again = false
  /** How the same words stand that he said again later: what was cut off the first time is what he asked for then. */
  const later = new Map<string, Stands>()
  while (out.length < asked.length) {
    // What he added while it worked is part of that work, and goes the same way.
    const newest = out.length, to = asked[newest - 1]?.at ?? Infinity
    let first = newest
    while (asked[first + 1] && !ends.some((e) => e.at >= asked[first + 1]!.at && e.at < asked[first]!.at)) first++
    const here = (at: number) => at >= asked[first]!.at && at < to
    const end = ends.find((e) => here(e.at))?.outcome
    let stands: Stands =
      !newest && now.works ? (now.waits ? "waits" : "working")
      : end === "interrupted" ? "stopped"
      : end === "failed" ? "failed"
      : fails.some((c) => here(c.at)) ? "check"
      : now.noes.some(here) ? "no"
      : "done"
    const part = asked.slice(newest, first + 1)
    if (again && CUT.has(stands)) stands = out.at(-1)!.stands
    else again = false
    again ||= part.some((m) => AGAIN.test(m.text))
    for (const m of part) {
      const same = flat(m.text), its = CUT.has(stands) ? later.get(same) ?? stands : stands
      if (!later.has(same)) later.set(same, its)
      out.push({ id: m.id, text: headline(m.text), stands: its })
    }
  }
  return out
}