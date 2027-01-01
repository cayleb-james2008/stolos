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

/** The steps of a command line, each with what stands after it. Nothing in quotes and no text handed over with "<<" is a step. */
function commandSteps(command: string): { text: string; next: string }[] {
  const all = command.replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|$)/g, "$3")
  const steps: { text: string; next: string }[] = []
  let text = "", quote = ""
  const over = (next: string) => {
    if (text.trim()) steps.push({ text: text.trim(), next })
    text = ""
  }
  for (let i = 0; i < all.length; i++) {
    const c = all[i]!, two = all.slice(i, i + 2)
    if (c === "\\") text += c + (all[++i] ?? "")
    else if (quote || c === "'" || c === '"') {
      text += c
      quote = quote ? (c === quote ? "" : quote) : c
    } else if (two === "&&" || two === "||") over(all.slice(i, ++i + 1))
    else if (c === ";" || c === "|" || c === "\n") over(c)
    else text += c
  }
  over("")
  return steps
}

/** What is run, without how: no "timeout 60", no settings in front, no ">" behind. */
function bare(step: string): string {
  let now = step.replace(/\s*\d?>+\s*(&\d|\S+)/g, "").replace(/^[({]\s*/, "").replace(/^systemd-run\s.*?\s--\s+/, "")
  if (!now.includes("(")) now = now.replace(/\s*[)}]$/, "")
  for (let before = ""; before !== now; ) {
    before = now
    now = now.replace(/^(\w+=("[^"]*"|'[^']*'|\S*)|env|exec|time|nohup|setsid|nice(\s+-n)?\s+-?\d+|timeout(\s+-\S+)*\s+\d+\w*|taskset\s+-c\s+\S+)\s+/, "")
  }
  return now.trim()
}

const NAMED = String.raw`[\w:.-]*(test|check|lint|verify|build|e2e|smoke|prove)[\w:.-]*`
/** The programs that check something, and scripts that say so in their name. Not every command with the word "test" in it. */
const CHECK = new RegExp([
  String.raw`^(npm|pnpm|yarn|bun)\s+(-\S+\s+)*(run\s+)?(-\S+\s+)*(${NAMED}|t)(\s|$)`,
  String.raw`^node\s+(-\S+\s+)*--test\b`,
  String.raw`^((npx|bunx)\s+(-\S+\s+)*)?(\S*/)?(vitest|jest|tsc|eslint|playwright\s+test|pytest|mypy|selene|luau-analyze)(\s|$)`,
  String.raw`^python3?\s+(-\S+\s+)*-m\s+(pytest|unittest)\b`,
  String.raw`^(cargo|go|make|just|ruff|blood|zig|rojo|forge)\s+(-\S+\s+)*(test|check|clippy|vet|lint|build|verify)\b`,
  String.raw`^((bash|sh|node|bun|python3?)\s+(-\S+\s+)*)?(\S*/)?${NAMED}\.(sh|[mc]?[jt]s|py|luau?)(\s|$)`,
].join("|"), "i")

/** A command counts as a check when one of its steps runs one, not when it only reads, moves or names test files. */
export const isCheck = (command: string): boolean => commandSteps(command).some((step) => CHECK.test(bare(step.text)))

function outputText(part: any): string {
  if (part.type === "shell") return part.output?.output ?? ""
  return (part.state?.content ?? []).map((c: any) => c.text ?? "").join("\n")
}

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
/** The newest check and how it went. What cannot be told is called "ran", never passed. */
export function lastCheck(messages: any[]): Check | null {
  const call = toolCalls(messages).find((c) => /(^|\.)(shell|bash)$/.test(c.tool) && isCheck(String(c.input?.command ?? "")))
  if (!call) return null
  const steps = commandSteps(String(call.input.command)), at = steps.findLastIndex((step) => CHECK.test(bare(step.text)))
  const command = line(bare(steps[at]!.text), 120)
  if (call.status === "running") return { command, verdict: "running", detail: "" }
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

/** Any text as one line that is not too long. */
export const line = (text: unknown, max = 70): string => {
  const one = String(text ?? "").replace(/\s+/g, " ").trim()
  return one.length > max ? one.slice(0, max - 1) + "…" : one
}
/** A command without the "cd" in front: where it runs says nothing to him. */
export const withoutFolder = (command: string): string => command.replace(/^\s*cd\s+("[^"]*"|'[^']*'|\S+?)\s*(&&|;|\n)\s*/, "")
const fileOf = (input: any): string => String(input?.path ?? input?.filePath ?? "").replace(/\/+$/, "").split("/").pop() ?? ""

/** One step in words, as it is taken. */
const DOING: [RegExp, (input: any) => string][] = [
  [/todo_?write$/, () => "Writing down its steps"],
  [/(shell|bash)$/, (input) => `Running ${line(withoutFolder(String(input.command ?? ""))) || "a command"}`],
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
