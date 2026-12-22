// Which of his projects his words mean: pure matching, no model, no I/O.
export type KnownProject = { name: string; path: string };

const LETTER = "[\\p{L}\\p{N}]";
const TOOL_WORD = "skill|skills|plugin|plugins|agent|agents|tool|tools|command|commands|subagent|subagents|mcp";
const CALL_VERB = "using|use|uses|load|loads|call|calling|run|running|invoke|invoking";

function squash(text: string): string {
  return text.toLowerCase().replace(/[\s-]+/g, "");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Pasted conversation history is not the request he is making now.
function ownWords(text: string): string {
  return text.replace(/<conversations?\b[^>]*>[\s\S]*?<\/conversations?>/gi, " ");
}

// Case, spaces and hyphens do not count; the name has to stand as a whole word.
function matcherFor(name: string): RegExp | null {
  const chars = [...squash(name)];
  if (!chars.length) return null;
  const body = chars.map(escapeRegExp).join("[\\s-]*");
  return new RegExp("(?<!" + LETTER + ")" + body + "(?!" + LETTER + ")", "giu");
}

// `/fleet` and "the fleet skill" call a tool, they do not name a project.
function namesTool(text: string, start: number, end: number): boolean {
  if (start > 0 && text[start - 1] === "/") return true;
  const after = text.slice(end);
  if (new RegExp("^[`'\"]?\\s+(?:" + TOOL_WORD + ")\\b", "i").test(after)) return true;
  const before = text.slice(Math.max(0, start - 24), start);
  if (new RegExp("\\b(?:" + CALL_VERB + ")\\s+(?:the\\s+|a\\s+|an\\s+)?$", "i").test(before)) return true;
  // "with your fleet" at the end of a sentence talks about the tool, not a folder.
  return /^[.,!?;:)]*\s*$/.test(after) && /\b(?:your|my|our)\s+$/i.test(before);
}

export function whichProject(text: string, known: KnownProject[]): KnownProject | null {
  if (!text || !text.trim()) return null;
  const words = ownWords(text);
  let best: { project: KnownProject; start: number; length: number } | null = null;
  for (const project of known) {
    const re = matcherFor(project.name);
    if (!re) continue;
    let hit: RegExpExecArray | null;
    while ((hit = re.exec(words))) {
      if (namesTool(words, hit.index, hit.index + hit[0].length)) continue;
      const start = hit.index;
      const length = hit[0].length;
      if (!best || start < best.start || (start === best.start && length > best.length)) best = { project, start, length };
      break;
    }
  }
  return best ? best.project : null;
}
