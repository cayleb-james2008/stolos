// The start screen stands still while his mouse is on it. A chat that ends or asks him something says so at its own place:
// lists that move under his hand make him open another chat than he aimed at.
import type { Home, Row } from "./parse.ts"

export type List = keyof Home
/** A row, and the list it belongs to by now, wherever it stands. */
export type Placed = Row & { list: List }
export type Places = Record<List, Placed[]>

const LISTS: List[] = ["waiting", "working", "left", "done"]
/** What he sees of one chat, also while it is a helper of it that asks. */
const chatOf = (row: Row): string => row.root ?? row.id

/** The lists of now in the places of before. What is new stands at the end of its list, what is gone is gone. */
export function inPlace(before: Places | null, now: Home): Places {
  const all = LISTS.flatMap((list) => now[list].map((row): Placed => ({ ...row, list })))
  const known = new Map(all.map((row) => [chatOf(row), row])), had = new Set<string>()
  const places = {} as Places
  for (const list of LISTS) {
    places[list] = (before?.[list] ?? []).flatMap((row) => known.get(chatOf(row)) ?? [])
    for (const row of places[list]) had.add(chatOf(row))
  }
  for (const row of all) if (!had.has(chatOf(row))) places[row.list].push(row)
  return places
}