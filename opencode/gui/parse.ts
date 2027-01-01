// Plain functions that turn server records into what the screens say. No host calls here.
import { bare, checks, commandSteps, inWords, isCheck } from "./commands.ts"
import { saidNo, STANDS } from "./words.ts"
import type { Tested } from "./asked.ts"

export type Tick = { text: string; done: boolean }
export type Check = { command: string; verdict: "passed" | "failed" | "ran"; detail: string }

/** A run that is in Stolos only, because another service does the work there. */
export type Run = { id: string; title: string; status: string; at: number; unseen: boolean; left?: string }

/** From what Stolos says of itself. Its chats in OpenCode are in OpenCode's own lists already. */
export function runsOf(state: any): Run[] {
  return (Array.isArray(state?.sessions) ? state.sessions : [])
    .filter((s: any) => s?.id && s.turns && !s.inOpenCode)
    .map((s: any) => ({ id: s.id, title: String(s.title || "Untitled run"), status: String(s.status), at: Number(s.updatedAt) || 0, unseen: s.unseen === true, ...(s.left ? { left: String(s.left) } : {}) }))
}

export type Row = { id: string; title: string; at: number; note: string; stolos?: true }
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
    else if (run.status === "running") all.working.push(row("only in Stolos"))
    else if (run.status === "error" && run.unseen) all.waiting.push(row("stopped with an error in Stolos"))
    else if (run.left) {
      if (run.at >= Date.now() - LEFT_MS) all.left.push(row(run.left + ", only in Stolos"))
    } else if (run.at >= midnight) all.done.push(row(run.unseen ? "new, only in Stolos" : "only in Stolos"))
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

function outputText(part: any): string {
  if (part.type === "shell") return part.output?.output ?? ""
  return (part.state?.content ?? []).map((c: any) => c.text ?? "").join("\n")
}

const refused = (part: any): boolean => saidNo(part.state?.error?.message ?? outputText(part)) !== null
/** When he said no to a step. */
export const noesIn = (messages: any[]): number[] =>
  messages.flatMap((m) => (m.type === "assistant" ? (m.content ?? []) : []).filter((p: any) => p.type === "tool" && refused(p)).map((p: any) => p.time?.completed ?? m.time?.created ?? 0))

/** How test programs say it at their end: "passed=12 failed=0", "ℹ pass 12", "1 failed, 12 passed". Which of the two is meant
 *  by a number depends on the form, so each line is read by the first that fits. */
const FORMS: [RegExp, number, number][] = [
  [/(pass|fail)\w*"?\s*[=:]\s*(\d+)/gi, 1, 2],
  [/^\W*(pass|fail)\w*\s+(\d+)\s*$/gi, 1, 2],
  [/(?:^|[^\w.])(\d+)\s+(?:tests?\s+)?(pass|fail)(?:ed|ing|ures?)?\b/gi, 2, 1],
]
function counts(output: string): { passed: number; failed: number; any: boolean } | null {
  const said: Record<string, number[]> = { pass: [], fail: [] }
  for (const raw of output.replace(/\\n|"output"\s*:\s*"/g, "\n").replace(/(\\u001b|\x1b)\[[\d;]*m/g, "").split("\n")) {
    const row = raw.replace(/["}\],\s]+$/, "")
    if (row.length > 400) continue
    for (const [form, word, number] of FORMS) {
      const found = [...row.matchAll(form)]
      for (const m of found) said[m[word]!.toLowerCase()]!.push(Number(m[number]))
      if (found.length) break
    }
  }
  const { pass, fail } = said as { pass: number[]; fail: number[] }
  return pass.length || fail.length ? { passed: pass.at(-1) ?? 0, failed: fail.at(-1) ?? 0, any: fail.some((n) => n > 0) } : null
}
/** The newest check that is over, and how it went. What cannot be told is called "ran", never passed. */
export function lastCheck(messages: any[]): Check | null {
  const over = (status: string) => status === "completed" || status === "error"
  const call = toolCalls(messages).find((c) => over(c.status) && /(^|\.)(shell|bash)$/.test(c.tool) && isCheck(String(c.input?.command ?? "")) && !(c.status === "error" && refused(c.part)))
  if (!call) return null
  const steps = commandSteps(String(call.input.command)), at = steps.findLastIndex((step) => checks(step.text))
  const command = line(bare(steps[at]!.text).replace(/^(bash|sh|node|bun|python3?)\s+(?=\S*\.\w+)/, ""), 120)
  const output = outputText(call.part), said = counts(output)
  if (said?.any) return { command, verdict: "failed", detail: `${said.failed || "Some"} failed${said.passed ? `, ${said.passed} passed` : ""}` }
  // The number a command ends with is that of its last step, and a script only tells it when it returned it for its one command.
  const alone = at === steps.length - 1 || steps.slice(at).every((step) => step.next === "&&" || !step.next)
  const one = !call.inner || (call.part.state?.metadata?.toolCalls ?? []).filter((c: any) => c.tool === "shell").length === 1
  const code = call.part.type === "shell" ? call.part.exit
    : call.part.state?.metadata?.exit ?? (one ? Number(/"exitCode"\s*:\s*(-?\d+)/.exec(output)?.[1] ?? NaN) : NaN)
  const failed = call.status === "error" || (alone && typeof code === "number" && code > 0)
  return { command, verdict: failed ? "failed" : said?.passed || (alone && code === 0) ? "passed" : "ran", detail: said?.passed ? `${said.passed} passed` : "" }
}

/** When checks ran and whether they failed. One that could not be told is left out. */
export const checksIn = (messages: any[]): Tested[] =>
  messages.flatMap((m) => {
    const verdict = lastCheck([m])?.verdict
    return verdict === "passed" || verdict === "failed" ? [{ at: Number(m.time?.created) || 0, failed: verdict === "failed" }] : []
  })

const ASIDE = new Set(["system", "synthetic", "skill", "agent-switched", "model-switched", "location-switched"])
/** The messages of his newest request, newest first. What he added while it worked belongs to it. */
export function newestRequest(messages: any[]): any[] {
  const at = messages.findIndex((m, i) => {
    const before = m.type === "user" && messages.slice(i + 1).find((x) => !ASIDE.has(x.type))
    return m.type === "user" && (!before || before.type === "idle")
  })
  return at < 0 ? messages : messages.slice(0, at + 1)
}

/** Why work that has ended is not done, in a few words; "" when nothing says so. `ticks`: the boxes of its run page. */
export function unfinished(outcome: string | undefined, check: Check | null, ticks: Tick[]): string {
  if (outcome === "failed") return STANDS.failed
  if (outcome === "interrupted") return STANDS.stopped
  if (check?.verdict === "failed") return STANDS.check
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

/** What a helper does now, by its newest step. Stolos and the panel in OpenCode say the same words. */
export function doing(messages: any[]): string {
  const call = toolCalls(messages)[0]
  if (!call) return "Thinking it through"
  return DOING.find(([pattern]) => pattern.test(call.tool))?.[1](call.input ?? {}) ?? "Working"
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
