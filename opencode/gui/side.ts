// What the side of a chat says, as plain functions: how the chat stands, what its agent said last, the pictures it made, and
// what is still to do. Stolos and the panel in OpenCode both use them, so they say the same.
import { lasted, line, newestRequest, plain, type Tick } from "./parse.ts"

/** The first thing a text says, as one plain line: for a row, not for reading. */
export function firstWords(text: string, max = 180): string {
  const rows = text.replace(/```[\s\S]*?(```|$)/g, "").split("\n").map((row) => row.trim())
  const row = rows.find((r) => r && !/^(\||[-=*_]{3,}$|<)/.test(r)) ?? ""
  const words = plain(row.replace(/^(#{1,6}|[-*>]|\d+[.)])\s+/, ""))
  const end = /^.{12,}?[.!?](?=\s|$)/.exec(words)?.[0] ?? words
  return line(end.replace(/:$/, ""), max)
}

/** The newest thing its agent said in these messages, newest first. */
export function saidLast(messages: any[]): string {
  for (const m of messages) {
    if (m.type !== "assistant") continue
    const text = (m.content ?? []).findLast((p: any) => p?.type === "text" && String(p.text ?? "").trim())
    if (text) return firstWords(String(text.text))
  }
  return ""
}

export type Picture = { key: string; src: string; name: string; at: number }
const MOST = 12
/** The pictures its agent made or looked at, newest first. */
export function picturesIn(messages: any[], most = MOST): Picture[] {
  const out: Picture[] = []
  for (const m of messages) {
    for (const part of m.type === "assistant" ? [...(m.content ?? [])].reverse() : []) {
      const files: any[] = Array.isArray(part?.state?.content) ? part.state.content : []
      for (let i = files.length - 1; i >= 0; i--) {
        const f = files[i]
        if (f?.type !== "file" || !/^image\/(png|jpeg|webp|gif)$/.test(f.mime) || !/^(data:image\/|https?:)/.test(f.uri ?? "")) continue
        out.push({ key: `${m.id}:${part.id}:${i}`, src: f.uri, name: pictureName(f.name), at: Number(part.time?.completed ?? m.time?.created) || 0 })
        if (out.length >= most) return out
      }
    }
  }
  return out
}
/** "/shots/phone-2.png" is "Phone 2". */
export function pictureName(path: unknown): string {
  const words = String(path ?? "").split("/").pop()!.replace(/\.\w+$/, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim()
  return words && !/^[0-9a-f]{8,}$/i.test(words) ? words[0]!.toUpperCase() + words.slice(1) : "Picture"
}

/** "Dec 31 12:24 and 12:27 PM (by phone): " before what was said then. */
const DATED = /^(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* \d{1,2}|\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*)(?:(?:[^"“]{0,80}?:\s*(?=["“]))|(?:[, ]+\d{1,2}:\d\d(?: [AP]M)?)?(?: \([^)]*\))?:\s*)/
/** One thing still to do, short enough for one line: without its number, the day it was said, or how it was settled. */
export function shortTick(text: string): string {
  let words = plain(text).replace(/^(?:(?:[A-Z]{1,2}\d{1,2}|\d{1,2}(?:\.\d{1,2})+)[.):]?\s+|\d{1,2}[.)]\s+)+/, "")
  words = words.replace(DATED, "")
  words = words.split(" · ")[0]!.replace(/^["“](.{12,}?)["”].*$/, "$1").replace(/^["“]/, "")
  const cut = /^(.{16,}?)(?::\s| \(|; | – | — |\. )/.exec(words)?.[1] ?? words
  return line(cut[0] ? cut[0].toUpperCase() + cut.slice(1) : cut, 110)
}
export const openTicks = (ticks: Tick[]): { text: string; full: string }[] =>
  ticks.filter((t) => !t.done).map((t) => ({ text: shortTick(t.text), full: t.text }))

/** How a chat stands. `from`: when he asked for what it does now; `to`: when that was over. */
export type Standing = { how: "works" | "waits" | "done" | "stopped" | "failed" | "new"; from: number; to: number; said: string; waited: number }
/** So long a question of its stood open. That time is his, not its. */
const waitedIn = (messages: any[]): number =>
  messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).reduce((ms, p) => (p.type === "tool" && p.name === "question" && p.time?.completed ? ms + p.time.completed - (p.time.ran ?? p.time.created) : ms), 0)
export function standing(session: any, messages: any[], now: { works: boolean; waits: boolean }): Standing {
  const request = newestRequest(messages), first = request.at(-1)
  const from = Number(first?.type === "user" ? first.time?.created : session?.time?.busy) || 0
  const to = Number(session?.time?.idle) || 0
  const how = now.waits ? "waits" : now.works ? "works" : !to ? "new" : session.outcome === "interrupted" ? "stopped" : session.outcome === "failed" ? "failed" : "done"
  return { how, from, to, said: saidLast(request), waited: waitedIn(request) }
}

/** All of a line that may be cut, for pointing at it. A short one stands there whole already. */
export const ifCut = (words: string): string | undefined => (words.length > 44 ? words : undefined)

export const TITLES: Record<Standing["how"], string> = { works: "Working", waits: "Waits for you", done: "Finished", stopped: "Stopped", failed: "Stopped with an error", new: "Ready" }
/** What stands over it. With steps of its plan still open its answer is over, but the work is not finished. */
export const titleOf = (how: Standing["how"], open: boolean): string => (how === "done" && open ? "Ended" : TITLES[how])
/** "took 25 min": from his words to its last ones, without the time it waited for him. */
export const took = (ms: number): string =>
  ms <= 0 ? "" : "took " + (ms < 59_500 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : lasted(ms))

const two = (n: number): string => String(n).padStart(2, "0")
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** "4:15 PM" */
export const clock = (at: number): string => {
  const d = new Date(at), h = d.getHours()
  return `${h % 12 || 12}:${two(d.getMinutes())} ${h < 12 ? "AM" : "PM"}`
}
/** The time today, the day and time within a week, else the date. */
export function moment(at: number, now: number): string {
  const midnight = new Date(now).setHours(0, 0, 0, 0), days = Math.round((new Date(at).setHours(0, 0, 0, 0) - midnight) / 86_400_000)
  if (!days) return clock(at)
  if (days === 1) return "tomorrow " + clock(at)
  if (days === -1) return "yesterday " + clock(at)
  return Math.abs(days) < 7 ? `${DAYS[new Date(at).getDay()]} ${clock(at)}` : `${MONTHS[new Date(at).getMonth()]} ${new Date(at).getDate()}`
}

/** How full one of his plans is: the window that is closest to its end. */
export type Plan = { name: string; window: string; percent: number; resets: number }
const WINDOWS: [RegExp, string][] = [[/^(\d+)\s*d\b.*/i, "$1 days"], [/^(\d+)\s*h\b.*/i, "$1 hours"]]
export function plansOf(connections: unknown): Plan[] {
  const list = Array.isArray((connections as any)?.connections) ? (connections as any).connections : Array.isArray(connections) ? connections : []
  return list.flatMap((c: any): Plan[] => {
    const meters: any[] = (c?.quota?.length ? c.quota : c?.usage) ?? []
    const real = meters.filter((m) => typeof m?.percent === "number" && m.percent >= 0)
    if (!c?.name || !real.length) return []
    const top = real.reduce((a, b) => (b.percent > a.percent ? b : a))
    const label = WINDOWS.reduce((t, [from, to]) => t.replace(from, to), String(top.label ?? "").trim())
    return [{ name: String(c.name), window: label, percent: Math.min(100, Math.round(top.percent)), resets: Date.parse(top.resetsAt ?? "") || 0 }]
  }).sort((a: Plan, b: Plan) => b.percent - a.percent)
}
/** From here on a plan is nearly used up, and from there on as good as empty. */
export const LOW = 80, OUT = 95