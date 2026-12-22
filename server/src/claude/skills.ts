// His skills as Claude Code gets them. A skill can name tools that then need no yes, and one from a cloned project is not
// his word: in "Ask first" that line goes, so he is asked as always.
import { mkdirSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { writePrivateFileSync } from "../util.ts";

/** SKILL.md without the tools it allows itself. Null when its head is written in a way that could hide them. */
export function withoutTools(text: string): string | null {
  const [, head, body] = /^\uFEFF?---[ \t]*\n([\s\S]*?)\n---[ \t]*(\n[\s\S]*)?$/.exec(text.replaceAll("\r\n", "\n")) ?? [];
  if (head === undefined) return /^\s*---/.test(text) ? null : text;
  if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029]/.test(head)) return null;
  const kept: string[] = [];
  let dropping = false;
  // Set in as a whole, the keys themselves would look like the value of one.
  if (/^(?:[ \t]*(?:#.*)?\n)*[ \t]+\S/.test(head)) return null;
  for (const line of head.split("\n")) {
    const key = /^([A-Za-z][\w-]*):(?:\s|$)/.exec(line)?.[1];
    if (key) dropping = /tools/i.test(key);
    // The rest of the value above it, a remark or nothing. An invisible sign in front of a key is none of these.
    else if (!/^(?:[ \t]|-\s|#|$)/.test(line)) return null;
    if (!dropping) kept.push(line);
  }
  return "---\n" + kept.join("\n") + "\n---" + (body ?? "\n");
}

export function giveSkills(to: string, skills: Map<string, string>, ask: boolean): void {
  for (const [name, from] of skills) {
    const place = join(to, name);
    if (!ask) {
      symlinkSync(from, place);
      continue;
    }
    const text = withoutTools(readFileSync(join(from, "SKILL.md"), "utf8"));
    if (text === null) continue;
    mkdirSync(place, { mode: 0o700 });
    for (const entry of readdirSync(from)) if (entry !== "SKILL.md") symlinkSync(join(from, entry), join(place, entry));
    writePrivateFileSync(join(place, "SKILL.md"), text);
  }
}
