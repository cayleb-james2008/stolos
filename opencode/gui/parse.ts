// Plain functions that turn server records into what the screens say. No host calls here.

export type Tick = { text: string; done: boolean }
export type Check = { command: string; verdict: "passed" | "failed" | "ran" | "running"; detail: string }

/** A run that is in Stolos only, because another service does the work there. */
export type Run = { id: string; title: string; status: string; at: number; unseen: boolean }

/** From what Stolos says of itself. Its chats in OpenCode are in OpenCode's own lists already. */
export function runsOf(state: any): Run[] {
  return (Array.isArray(state?.sessions) ? state.sessions : [])
    .filter((s: any) => s?.id && s.turns && !s.inOpenCode)
    .map((s: any) => ({ id: s.id, title: String(s.title || "Untitled run"), status: String(s.status), at: Number(s.updatedAt) || 0, unseen: s.unseen === true }))
}

export type Row = { id: string; title: string; at: number; note: string; stolos?: true }
export type Home = { working: Row[]; waiting: Row[]; done: Row[] }

/** The three lists with Stolos's own runs in them, newest first. */
export function withRuns(home: Home, runs: Run[], midnight: number): Home {
  const all: Home = { working: [...home.working], waiting: [...home.waiting], done: [...home.done] }
  for (const run of runs) {
    const row = (note: string): Row => ({ id: run.id, title: run.title, at: run.at, note, stolos: true })
    if (run.status === "attention") all.waiting.push(row("needs you in Stolos"))
    else if (run.status === "running") all.working.push(row("in Stolos"))
    else if (run.status === "error" && run.unseen) all.waiting.push(row("stopped with an error in Stolos"))
    else if (run.at >= midnight) all.done.push(row(run.unseen ? "new in Stolos" : "in Stolos"))
  }
  for (const rows of Object.values(all)) rows.sort((a, b) => b.at - a.at)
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

const CHECK = /\b(tests?|pytest|unittest|vitest|jest|checks?|lint|tsc|verify|clippy|typecheck|build)\b/i
const LOOKING = /^(\w+=\S+\s+)*(cat|ls|grep|rg|sed|awk|head|tail|find|git|cd|rm|cp|mv|mkdir|echo|printf|wc|less|which|file|stat|diff|chmod|touch|pip|npm (i|install)|pnpm (add|install))\b/

/** A command counts as a check when one of its steps runs one, not when it only reads or moves test files. */
export function isCheck(command: string): boolean {
  return command.split(/&&|\|\||[;|\n]/).map((step) => step.trim()).some((step) => CHECK.test(step) && !LOOKING.test(step))
}

function outputText(part: any): string {
  if (part.type === "shell") return part.output?.output ?? ""
  return (part.state?.content ?? []).map((c: any) => c.text ?? "").join("\n")
}

export function lastCheck(messages: any[]): Check | null {
  const call = toolCalls(messages).find((c) => /(^|\.)(shell|bash)$/.test(c.tool) && isCheck(String(c.input?.command ?? "")))
  if (!call) return null
  const command = (String(call.input.command).split("\n").find(isCheck) ?? String(call.input.command)).trim()
  const output = outputText(call.part)
  // A code-mode result only tells the exit code when the script returned it, and only for its one shell call.
  const oneShell = !call.inner || (call.part.state?.metadata?.toolCalls ?? []).filter((c: any) => c.tool === "shell").length === 1
  const code = call.part.type === "shell" ? call.part.exit
    : call.part.state?.metadata?.exit ?? (oneShell ? Number(/"exitCode"\s*:\s*(-?\d+)/.exec(output)?.[1] ?? NaN) : NaN)
  let verdict: Check["verdict"] = "ran"
  if (call.status === "running") verdict = "running"
  else if (call.status === "error" || (typeof code === "number" && code > 0)) verdict = "failed"
  else if (code === 0) verdict = "passed"
  const text = /"output"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(output)?.[1]?.replace(/\\n/g, "\n") ?? output
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !/^[{}\[\]=\-_.]+$/.test(l) && !l.startsWith("{"))
  return { command, verdict, detail: oneShell ? (lines[lines.length - 1] ?? "").slice(0, 120) : "" }
}

const DOING: [RegExp, string][] = [
  [/(shell|bash)$/, "running a command"],
  [/(edit|write|patch)$/, "editing files"],
  [/(read|glob|grep|list)$/, "reading files"],
  [/(search|fetch)/, "looking things up"],
  [/subagent$/, "waiting on its own helper"],
  [/question$/, "asking you something"],
]

export function doing(messages: any[]): string {
  const call = toolCalls(messages)[0]
  if (!call) return "thinking it through"
  return DOING.find(([pattern]) => pattern.test(call.tool))?.[1] ?? "working"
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
