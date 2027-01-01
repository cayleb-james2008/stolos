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

/** The same in the middle of a sentence, and a command there are no words for as it stands. */
export function thisStep(command: string, most = 80): string {
  const does = wouldDo(command), line = command.replace(/\s+/g, " ").trim()
  return does ? does.charAt(0).toLowerCase() + does.slice(1) : line.length > most ? line.slice(0, most - 1) + "…" : line
}