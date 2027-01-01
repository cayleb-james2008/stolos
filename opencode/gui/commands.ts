// What a command line does, in words, and whether it checks something. Plain functions on text.

/** The steps of a command line, each with what stands after it. Nothing in quotes and no text handed over with "<<" is a step. */
export function commandSteps(command: string): { text: string; next: string }[] {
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
export function bare(step: string): string {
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

/** One step of a command line that checks something. */
export const checks = (step: string): boolean => CHECK.test(bare(step))
/** A command counts as a check when one of its steps runs one, not when it only reads, moves or names test files. */
export const isCheck = (command: string): boolean => commandSteps(command).some((step) => checks(step.text))

/** What a check is called, and the files it was told to look at, however it was started. */
function named(command: string): { name: string; files: string[] } {
  const words = command.split(/\s+/).filter((w) => w && (w === "--test" || !w.startsWith("-")))
  while (words.length > 1 && /^(npx|bunx|npm|pnpm|yarn|bun|run|python3?|bash|sh)$/.test(words[0]!)) words.shift()
  if (words[0] === "node" && words[1] !== "--test") words.shift()
  const first = (words.shift() ?? "").split("/").pop()!
  const name = /^(node|cargo|go|make|just|ruff|blood|zig|rojo|forge|playwright)$/.test(first) ? first + " " + (words.shift() ?? "") : first === "t" ? "test" : first
  const files = words.filter((w) => /[./]/.test(w))
  return { name, files: files.some((f) => f.includes("*")) ? [] : files }
}
/** Whether one check that passes says that another is right again: the same one, or the whole of which that was a part. */
export function covers(passed: string, failed: string): boolean {
  const now = named(passed), before = named(failed)
  if (now.name !== before.name && !before.name.startsWith(now.name + ":")) return false
  return !now.files.length || !before.files.length || before.files.some((f) => now.files.includes(f))
}

/** A command without the "cd" in front: where it runs says nothing to him. */
export const withoutFolder = (command: string): string => command.replace(/^\s*cd\s+("[^"]*"|'[^']*'|\S+?)\s*(&&|;|\n)\s*/, "")

const GIT = String.raw`^git\s+(-[cC]\s+\S+\s+)*`
/** What a step is for, while it runs and afterwards. The first line that fits says it. */
const DOES: [RegExp, string, string][] = [
  [/^(npm|pnpm|yarn|bun|npx|vite|make|just|cargo|go|zig|rojo|blood)\b.*\bbuild\b/, "Building it", "Built it"],
  [CHECK, "Running a check", "Ran a check"],
  [/^(npm|pnpm|yarn|bun)\s+(i|install|ci|add)\b|^(uv\s+)?(pip3?|cargo|brew|apt(-get)?)\s+(install|add)\b|^(sudo\s+)?(pacman|yay|paru)\s+-S/, "Installing what it needs", "Installed what it needs"],
  [new RegExp(GIT + String.raw`push\b`), "Sending it to GitHub", "Sent it to GitHub"],
  [new RegExp(GIT + String.raw`(add|commit|tag|stash)\b`), "Saving it in Git", "Saved it in Git"],
  [new RegExp(GIT + String.raw`(pull|fetch|clone)\b`), "Getting the newest version", "Got the newest version"],
  [new RegExp(GIT + String.raw`(status|diff|log|show|blame|ls-files)\b`), "Looking at what changed", "Looked at what changed"],
  [/^git\b/, "Working in Git", "Worked in Git"],
  [/^gh\b/, "Working on GitHub", "Worked on GitHub"],
  [/^(sed|perl)\b.*\s-\w*i/, "Editing files", "Edited files"],
  [/^(grep|rg|ag|ack)\b/, "Searching the files", "Searched the files"],
  [/^(cat|head|tail|less|more|bat|sed|awk|jq|cut|sort|uniq|diff|cmp)\b/, "Reading files", "Read files"],
  [/^(ls|tree|find|fd|du|df|stat|file|wc|pwd|realpath|readlink|which)\b/, "Looking at the files", "Looked at the files"],
  [/^(rm|rmdir|shred|trash)\b/, "Deleting files", "Deleted files"],
  [/^(cp|mv|rsync)\b/, "Copying or moving files", "Copied or moved files"],
  [/^(mkdir|touch|ln)\b/, "Making files or folders", "Made files or folders"],
  [/^(tar|zip|unzip|gzip|gunzip)\b/, "Packing or unpacking files", "Packed or unpacked files"],
  [/^(chmod|chown)\b/, "Changing who may use files", "Changed who may use files"],
  [/^(curl|wget)\b/, "Asking a web address", "Asked a web address"],
  [/^p?kill(all)?\b/, "Stopping a program", "Stopped a program"],
  [/^(ps|pgrep|top|systemctl|journalctl|ss|lsof|free|uptime|nvidia-smi)\b/, "Looking at what runs here", "Looked at what runs here"],
  [/^(ffmpeg|ffprobe|convert|magick)\b/, "Working on pictures or sound", "Worked on pictures or sound"],
  [/^(python3?|node|bun|deno|bash|sh|ruby|perl|blender)\b|^\.{0,2}\/\S|^\S+\.(sh|py|[mc]?[jt]s)(\s|$)/, "Running a script", "Ran a script"],
]

/** A command in words, for someone who does not read commands. */
export const inWords = (command: string, now: boolean): string => plainly(command, now) || (now ? "Running a command" : "Ran a command")

/** The same, and "" when there are no words for it. Building and checking come before what stands around them. */
export function plainly(command: string, now: boolean): string {
  const steps = commandSteps(command).map((step) => bare(step.text).replace(/^(do|then|else|if|while|!)\s+/, ""))
  const found = steps.map((step) => DOES.findIndex(([fits]) => fits.test(step))).filter((at) => at >= 0)
  const does = DOES[found.find((at) => at < 2) ?? found[0] ?? -1]
  if (does) return does[now ? 1 : 2]
  if (steps.some((step) => /^sleep\b/.test(step))) return now ? "Waiting a moment" : "Waited a moment"
  return ""
}