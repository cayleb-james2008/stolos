// Plain functions that turn server records into what the screens say. No host calls here.
import { inWords } from "./commands.ts"
import { thisStep } from "./may.ts"
import { hisAnswer, STANDS } from "./words.ts"

export type Tick = { text: string; done: boolean }

/** A run that opens in Stolos, because another service than OpenCode does the work there. */
export type Run = { id: string; title: string; status: string; at: number; unseen: boolean; left?: string }

/** From what Stolos says of itself. Its chats in OpenCode are in OpenCode's own lists already. */
export function runsOf(state: any): Run[] {
  return (Array.isArray(state?.sessions) ? state.sessions : [])
    .filter((s: any) => s?.id && s.turns && !s.inOpenCode)
    .map((s: any) => ({ id: s.id, title: String(s.title || "Untitled run"), status: String(s.status), at: Number(s.updatedAt) || 0, unseen: s.unseen === true, ...(s.left ? { left: String(s.left) } : {}) }))
}

/** `root`: the chat it belongs to, when the row opens one of its helpers. `said`: what its agent said last, while it works. */
export type Row = { id: string; title: string; at: number; note: string; stolos?: true; root?: string; said?: string }
/** `left`: what has ended and is not done. */
export type Home = { working: Row[]; waiting: Row[]; left: Row[]; done: Row[] }
/** So long what was not finished is listed. */
export const LEFT_MS = 2 * 86_400_000

/** The lists with Stolos's own runs in them, newest first; what he has not seen yet comes before the rest of what is done. */
export function withRuns(home: Home, runs: Run[], midnight: number): Home {
  const all: Home = { working: [...home.working], waiting: [...home.waiting], left: [...home.left], done: [...home.done] }
  for (const run of runs) {
    const row = (note: string): Row => ({ id: run.id, title: run.title, at: run.at, note, stolos: true })
    if (run.status === "attention") all.waiting.push(row("needs you in Stolos"))
    else if (run.status === "running") all.working.push(row("opens in Stolos"))
    else if (run.status === "error" && run.unseen) all.waiting.push(row("stopped with an error in Stolos"))
    else if (run.left) {
      if (run.at >= Date.now() - LEFT_MS) all.left.push(row(run.left + ", opens in Stolos"))
    } else if (run.at >= midnight) all.done.push(row(run.unseen ? "new, opens in Stolos" : "opens in Stolos"))
  }
  for (const rows of Object.values(all)) rows.sort((a, b) => b.at - a.at)
  const unseen = (row: Row) => Number(row.note.startsWith("new"))
  all.done.sort((a, b) => unseen(b) - unseen(a))
  return all
}

const BOX = /^\s{0,3}[-*] \[([ xX])\]\s+(.+)$/

export function runPageSession(text: string): string | null {
  const found = /^State:.*?Session:\s*`?([A-Za-z0-9_-]{8,})/m.exec(text)
  return found ? found[1]! : null
}

export function ticksFromRunPage(text: string): Tick[] {
  const ticks: Tick[] = []
  for (const line of text.split("\n")) {
    const found = BOX.exec(line)
    if (found) ticks.push({ done: found[1] !== " ", text: plain(found[2]!).replace(/^[A-Z]\d{1,2}\s+/, "") })
  }
  return ticks
}

export function plain(text: string): string {
  return text.replace(/\*\*|__|`/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim()
}

/** What a text of his is called in a list: a page he pasted goes by its first heading. */
export function headline(text: string): string {
  const head = /^\s*#{1,6}[ \t]+(\S.*)/.exec(text)?.[1]
  return head ? plain(head.split(/\s#{1,6}\s/)[0]!) : text
}

/** Every tool call in newest-first order, including the ones made inside a code-mode script. */
export function toolCalls(messages: any[]): { tool: string; input: any; status: string; part: any; inner: boolean }[] {
  const calls: { tool: string; input: any; status: string; part: any; inner: boolean }[] = []
  for (const message of messages) {
    if (message.type === "shell") {
      calls.push({ tool: "shell", input: { command: message.command }, status: message.status, part: message, inner: false })
      continue
    }
    const parts = message.type === "assistant" ? (message.content ?? []) : []
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]
      if (part.type !== "tool") continue
      const state = part.state ?? {}
      const inner: any[] = state.metadata?.toolCalls ?? []
      for (let j = inner.length - 1; j >= 0; j--) {
        calls.push({ tool: inner[j].tool, input: inner[j].input ?? {}, status: inner[j].status, part, inner: true })
      }
      if (!inner.length) calls.push({ tool: part.name, input: state.input ?? {}, status: state.status, part, inner: false })
    }
  }
  return calls
}

export function ticksFromMessages(messages: any[]): Tick[] {
  const call = toolCalls(messages).find((c) => /todo_?write$/i.test(c.tool) && Array.isArray(c.input?.todos))
  if (!call) return []
  return call.input.todos
    .filter((todo: any) => todo.status !== "cancelled")
    .map((todo: any) => ({ text: plain(String(todo.content ?? "")), done: todo.status === "completed" }))
}

export function outputText(part: any): string {
  if (part.type === "shell") return part.output?.output ?? ""
  return (part.state?.content ?? []).map((c: any) => c.text ?? "").join("\n")
}

const answerIn = (part: any) => hisAnswer(part.state?.error?.message ?? outputText(part))
/** It did not run, for he said no or something else first. */
export const refused = (part: any): boolean => answerIn(part) !== null
/** When he said no to a step. */
export const noesIn = (messages: any[]): number[] =>
  messages.flatMap((m) => (m.type === "assistant" ? (m.content ?? []) : []).filter((p: any) => p.type === "tool" && answerIn(p)?.no).map((p: any) => p.time?.completed ?? m.time?.created ?? 0))

/** What he said no to, as a line under the answer it happened in. `ids`: the messages of that answer. */
export type Noes = { ids: string[]; lines: string[] }
export function noLines(messages: any[]): Noes[] {
  const all: Noes[] = []
  let now: Noes | undefined
  for (const m of [...messages].reverse()) {
    if (m.type === "user" || m.type === "idle") now = undefined
    if (m.type !== "assistant") continue
    if (!now) all.push((now = { ids: [], lines: [] }))
    now.ids.push(m.id)
    for (const part of m.content ?? []) {
      const his = part.type === "tool" ? answerIn(part) : null
      if (!his?.no) continue
      const calls = toolCalls([{ ...m, content: [part] }]), call = calls.find((c) => c.status === "error" || c.status === "failed") ?? calls[0]
      const step = !call ? "a step" : /(shell|bash)$/.test(call.tool) ? thisStep(String(call.input?.command ?? "")) : inStep(call).replace(/^./, (c) => c.toLowerCase())
      now.lines.push("You said no to: " + step + (his.words ? ". “" + his.words + "”" : ""))
    }
  }
  return all.filter((a) => a.lines.length)
}

const ASIDE = new Set(["system", "synthetic", "skill", "agent-switched", "model-switched", "location-switched"])
/** The messages of his newest request, newest first. What he added while it worked belongs to it. */
export function newestRequest(messages: any[]): any[] {
  const at = messages.findIndex((m, i) => {
    const before = m.type === "user" && messages.slice(i + 1).find((x) => !ASIDE.has(x.type))
    return m.type === "user" && (!before || before.type === "idle")
  })
  return at < 0 ? messages : messages.slice(0, at + 1)
}

/** Why work that has ended is not done, in a few words; "" when nothing says so. `fails`: a check does. `ticks`: the boxes of
 *  its run page. */
export function unfinished(outcome: string | undefined, fails: boolean, ticks: Tick[]): string {
  if (outcome === "failed") return STANDS.failed
  if (outcome === "interrupted") return STANDS.stopped
  if (fails) return STANDS.check
  const done = ticks.filter((t) => t.done).length
  return ticks.length > done ? `${done} of ${ticks.length} done` : ""
}

/** The lines a patch takes away and puts in, without what stands around them. */
export function changedLines(patch: string, most: number): string[] {
  const at = patch.indexOf("\n@@")
  return at < 0 ? [] : patch.slice(at + 1).split("\n").filter((l) => /^[+-]/.test(l)).slice(0, most)
}

/** Any text as one line that is not too long. */
export const line = (text: unknown, max = 70): string => {
  const one = String(text ?? "").replace(/\s+/g, " ").trim()
  return one.length > max ? one.slice(0, max - 1) + "…" : one
}
const fileOf = (input: any): string => String(input?.path ?? input?.filePath ?? "").replace(/\/+$/, "").split("/").pop() ?? ""

/** One step in words, as it is taken. */
const DOING: [RegExp, (input: any) => string][] = [
  [/todo_?write$/, () => "Writing down its steps"],
  [/(shell|bash)$/, (input) => inWords(String(input.command ?? ""), true)],
  [/(edit|write|patch)$/, (input) => `Editing ${fileOf(input) || "a file"}`],
  [/read$/, (input) => `Reading ${fileOf(input) || "a file"}`],
  [/(glob|grep|list)$/, (input) => `Searching for ${line(input.pattern ?? input.query) || "something"}`],
  [/(search|fetch)/, (input) => `Looking up ${line(input.url ?? input.query) || "a page"}`],
  [/subagent$/, () => "Waiting on its own helper"],
  [/question$/, () => "Asking you something"],
  [/execute$/, () => "Running a script"],
  [/skill$/, () => "Reading how it is done"],
]

const inStep = (call: { tool: string; input: any }): string => DOING.find(([pattern]) => pattern.test(call.tool))?.[1](call.input ?? {}) ?? "Working"

/** What a helper does now, by its newest step. Stolos and the panel in OpenCode say the same words. */
export function doing(messages: any[]): string {
  const call = toolCalls(messages)[0]
  return call ? inStep(call) : "Thinking it through"
}

export function lasted(ms: number): string {
  const minutes = Math.floor(ms / 60000)
  if (minutes < 1) return "under a minute"
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `${hours} h ${minutes % 60} min` : `${Math.floor(hours / 24)} days`
}

export function ago(at: number, now: number): string {
  return now - at < 60000 ? "just now" : `${lasted(now - at).replace(/ h \d+ min$/, " h")} ago`
}
