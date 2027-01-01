// What a command would do, for the card that asks him and for the line about his answer. Every step is named, what deletes
// or overwrites by that name and first; or nothing is said at all: words that leave something out would get a yes he did
// not mean.
import { bare, commandSteps, plainly } from "./commands.ts"

const GIT = String.raw`^git\s+(-[cC]\s+\S+\s+)*`
/** Sent like this, what is there goes. */
const HARD = String.raw`\s(--force\S*|-f|--delete|--mirror|\+\S+)(\s|$)`
const GRAVE: [RegExp, string][] = [
  [/^(rm|rmdir|shred|trash|truncate|unlink)\b|^find\b.*\s-delete\b/, "Deleting files"],
  [new RegExp(GIT + String.raw`(reset\b.*--hard|clean|restore|checkout\s+(.*\s)?(--|\.)(\s|$)|stash\s+(drop|clear)|branch\s+-D)`), "Throwing away changes"],
  [new RegExp(GIT + String.raw`push\b.*` + HARD), "Overwriting what is on GitHub"],
  [/^gh\b.*\bdelete\b/, "Deleting something on GitHub"],
  [/^systemctl\s+(-\S+\s+)*(start|stop|restart|reload|enable|disable|mask|kill)\b/, "Starting or stopping a service"],
  [/^curl\b.*\s(-d|--data\S*|--json|-F|--form\S*|-T|--upload-file|(-X|--request)[\s=]*(POST|PUT|PATCH|DELETE))\b/i, "Sending something to a web address"],
]
/** These do nothing by themselves. */
const SILENT = /^(cd|echo|printf|sleep|true|false|wait|exit|set|export|test|for|while|until|read|pushd|popd|done|fi)\b|^(:|\[.*|\}|\))$/
/** Another command is hidden in one of these. */
const HIDES = /`|\$\(|<\(|\s-(exec|ok)\S*\s/

/** Something is put into a file, not only into nothing or into the other stream. */
const writes = (step: string): boolean =>
  /^tee\b/.test(bare(step)) || [...step.replace(/"[^"]*"|'[^']*'/g, '""').matchAll(/>{1,2}\|?\s*(\S+)/g)].some(([, to]) => !/^(&\d|&-|\/dev\/(null|stdout|stderr))/.test(to!))

export function wouldDo(command: string): string {
  if (HIDES.test(command.replace(/'[^']*'/g, ""))) return ""
  const first: string[] = [], then: string[] = []
  for (const { text } of commandSteps(command)) {
    const step = bare(text).replace(/^(do|then|else|if|while|!)\s+/, ""), grave = GRAVE.find(([fits]) => fits.test(step))?.[1]
    const puts = writes(text), does = grave ?? (puts && /^(cat|echo|printf|tee)\b/.test(step) ? "" : SILENT.test(step) ? "" : plainly(step, true))
    if (!does && !puts && !SILENT.test(step)) return ""
    if (does) (grave ? first : then).push(does)
    if (puts) then.push("Writing a file")
  }
  const [one = "", ...more] = [...new Set([...first, ...then])].map((words, i) => (i ? words.charAt(0).toLowerCase() + words.slice(1) : words))
  const last = more.pop()
  return last ? [one, ...more].join(", ") + " and " + last : one
}

/** All of it on one line, as far as there is room. */
function short(text: string, most: number): string {
  const one = text.replace(/\s+/g, " ").trim()
  return one.length > most ? one.slice(0, most - 1) + "…" : one
}

const MAY: Record<string, string> = {
  shell: "May it run this?", bash: "May it run this?", edit: "May it change this?", write: "May it write this?",
  external_directory: "May it work outside the project?", webfetch: "May it open this page?", read: "May it read this?",
}
/** What he is asked before a step. `words`: what the step would do, where there are words for it. */
export const mayIt = (action: string, words = ""): string => (words ? "May it do this?" : MAY[action] ?? "May it use “" + String(action).replace(/[_-]+/g, " ") + "”?")
/** The command of a step that waits for his yes. */
export const commandOf = (p: any): string => (["shell", "bash"].includes(p?.action) ? String(p.metadata?.command ?? (p.resources ?? []).join("\n")) : "")

/** What waits for him, in one line: the question itself, or the step that needs his yes. */
export function asksHim(asked: any[] | null, forms: any[] | null): string {
  const p = asked?.[0], f = forms?.[0]
  if (!p) {
    const first = (f?.fields ?? []).find((one: any) => !one.hidden)
    return String(first?.description || first?.title || f?.title || "")
  }
  const command = commandOf(p), words = wouldDo(command)
  const about = command || (p.metadata?.files ?? []).map((one: any) => String(one?.file ?? "").split("/").pop()).filter(Boolean).join(", ") || (p.resources ?? []).join(", ")
  return [mayIt(p.action, words), words || short(about, 120)].filter(Boolean).join(" ")
}

/** The same in the middle of a sentence, and a command there are no words for as it stands. */
export function thisStep(command: string, most = 80): string {
  const does = wouldDo(command)
  return does ? does.charAt(0).toLowerCase() + does.slice(1) : short(command, most)
}