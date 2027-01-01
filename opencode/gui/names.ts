// What a chat is called. Its name in OpenCode is often only his first words, cut off: a skill, or the path of a page to read.
import { headline, line } from "./parse.ts"

const SKILL = /^\s*[$/]([\w:-]+)(?=\s|$)/
const LOAD = /^Load the `?([\w:-]+)`? skill and follow it\.?\s*(?:Arguments?:?\s*)?/i
const READ = /^(?:please\s+)?(?:read|open|see)\s+[`"']?((?:~|\.{1,2})?\/[^\s`"',]*)[`"']?[\s,.:;]*/i
/** Names of pages that say nothing about what is in them. */
const DULL = /^(readme|page|notes?|index|skill|hand ?offs?|brief|todo|plan|tmp|scratch)$/i

/** "/notes/2026-12-30-shop-audit.md" is "shop audit"; nothing when the path was cut off. */
function pageName(path: string): string {
  if (path.endsWith("…")) return ""
  const words = path.replace(/\/+$/, "").split("/").pop()!.replace(/\.\w{1,5}$/, "").replace(/^\d{4}-\d\d-\d\d[-_]?|[-_]?\d{4}-\d\d-\d\d$/g, "").replace(/[-_]+/g, " ").trim()
  return DULL.test(words) ? "" : words
}

/** "make the menu close" is "Make the menu close"; "iPhone" stays. */
const capital = (words: string): string => (/^[a-z][A-Z]/.test(words) ? words : words.charAt(0).toUpperCase() + words.slice(1))

/** His first words as a name: without the skills he called, and by what the page is about that he had it read. */
export function chatName(text: string, max = 60): string {
  let words = text.trim(), skill = ""
  for (let m = SKILL.exec(words) ?? LOAD.exec(words); m; m = SKILL.exec(words) ?? LOAD.exec(words)) {
    skill ||= m[1]!.split(":").pop()!.replace(/[-_]+/g, " ")
    words = words.slice(m[0].length).trim()
  }
  const read = READ.exec(words)
  if (read) words = pageName(read[1]!) || words.slice(read[0].length).replace(/^(?:completely |fully )?(?:first|and|then|,)+\s*/i, "")
  words = line(headline(words.trim()).replace(/^[([{]\s*/, ""), max)
  return capital(words || skill)
}

/** A name that is only the beginning of a command: what he said first says more. */
export const isPoorName = (title: string): boolean => SKILL.test(title) || LOAD.test(title) || READ.test(title)

/** What he said first among a chat's first messages, oldest first. A goal he set is not in a message of his. */
export function firstText(messages: any[]): string {
  for (const m of messages) {
    if (m?.type === "user") return String(m.metadata?.displayText ?? m.text ?? "")
    const goal = m?.type === "synthetic" ? /<untrusted_objective>\s*([\s\S]*?)\s*<\/untrusted_objective>/.exec(String(m.text ?? ""))?.[1] : ""
    if (goal) return goal
  }
  return ""
}