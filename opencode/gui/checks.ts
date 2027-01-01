// The checks an agent runs, how each went, and which of them still fail. Plain functions on server records.
import { bare, checks, commandSteps, covers, isCheck } from "./commands.ts"
import { line, outputText, refused, toolCalls } from "./parse.ts"

export type Check = { command: string; verdict: "passed" | "failed" | "ran"; detail: string }
/** One that ran, and when. */
export type Ran = Check & { at: number }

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

/** The checks that ran, one for each message that had any. */
export const checksIn = (messages: any[]): Ran[] =>
  messages.flatMap((m) => {
    const check = lastCheck([m])
    return check ? [{ ...check, at: Number(m.time?.created) || 0 }] : []
  })

/** When the work in these messages came to rest. */
export const restsIn = (messages: any[]): { at: number }[] => messages.filter((m) => m.type === "idle").map((m) => ({ at: Number(m.time?.created) || 0 }))

/** The checks that still fail, newest first. Of each stretch of work the last one counts, for an agent tries until it is
 *  right; and it counts until the same check passes, for another one that passes says nothing of it. */
export function failing(all: Ran[], rests: { at: number }[]): Ran[] {
  const told = all.filter((c) => c.verdict !== "ran")
  const over = (at: number) => Math.min(...rests.filter((r) => r.at >= at).map((r) => r.at))
  return told
    .filter((c) => c.verdict === "failed" && !told.some((later) => later.at > c.at && (later.at <= over(c.at) || (later.verdict === "passed" && covers(later.command, c.command)))))
    .sort((a, b) => b.at - a.at)
}

/** Those to show beside the last check, each once. */
export const stillFailing = (all: Ran[], rests: { at: number }[], last: Check | null): Ran[] =>
  failing(all, rests).filter((c, i, list) => c.command !== last?.command && list.findIndex((x) => x.command === c.command) === i)
