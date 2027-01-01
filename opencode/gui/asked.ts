// What he asked for in a chat, newest first, and how each of it stands. Stolos and the panel in OpenCode both use this, so
// they say the same.
import { spoken } from "./spoken.ts"
import type { Stands } from "./words.ts"

export type Said = { id: string; text: string; at: number }
/** An end of work, and how it ended: OpenCode's own words for it. */
export type End = { at: number; outcome: string }
/** A check that ran, and whether it failed. */
export type Tested = { at: number; failed: boolean }
export type Asked = { id: string; text: string; stands: Stands }

/** "Yes", "continue" and the like are not a request of their own: they belong to the one before. */
const request = (text: string): boolean => {
  const { says, more } = spoken(text)
  return Boolean(more) || says === "other" || (says === "unsure" && text.trim().split(/\s+/).length > 3)
}

/** `said` and `ends` come newest first. `noes` are the times he said no to a step. */
export function askedFor(said: Said[], ends: End[], now: { works: boolean; waits: boolean; checks: Tested[]; noes: number[] }): Asked[] {
  const asked = said.filter((m) => request(m.text))
  // A check that failed counts until one passes, whichever request that was for.
  const passed = Math.max(0, ...now.checks.map((c) => (c.failed ? 0 : c.at)))
  const out: Asked[] = []
  while (out.length < asked.length) {
    // What he added while it worked is part of that work, and goes the same way.
    const newest = out.length, to = asked[newest - 1]?.at ?? Infinity
    let first = newest
    while (asked[first + 1] && !ends.some((e) => e.at >= asked[first + 1]!.at && e.at < asked[first]!.at)) first++
    const here = (at: number) => at >= asked[first]!.at && at < to
    const end = ends.find((e) => here(e.at))?.outcome
    const stands: Stands =
      !newest && now.works ? (now.waits ? "waits" : "working")
      : end === "interrupted" ? "stopped"
      : end === "failed" ? "failed"
      : now.checks.some((c) => c.failed && c.at > passed && here(c.at)) ? "check"
      : now.noes.some(here) ? "no"
      : "done"
    for (const m of asked.slice(newest, first + 1)) out.push({ id: m.id, text: m.text, stands })
  }
  return out
}
