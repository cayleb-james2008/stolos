// Voice-first fuzzy project router: exact match -> user/built-in voice aliases -> Levenshtein/trigram/phonetic match.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type KnownProject = { name: string; path: string };

const LETTER = "[\\p{L}\\p{N}]";
const TOOL_WORD = "skill|skills|plugin|plugins|agent|agents|tool|tools|command|commands|subagent|subagents|mcp";
const CALL_VERB = "using|use|uses|load|loads|call|calling|run|running|invoke|invoking|merge|merging";

/** Built-in voice-dictation mishearing aliases (user vault `voice-aliases.json` extends/overrides). */
export const DEFAULT_VOICE_ALIASES: Record<string, string> = {
  solos: "stolos", stolas: "stolos", openrail: "open-ro", openrow: "open-ro", openro: "open-ro",
  apotheca: "apotheka-studios", apotheka: "apotheka-studios", apothekastudios: "apotheka-studios",
  kyros: "bounce-radar", bounceradar: "bounce-radar", icaris: "icarus",
};

/** Generic single-word platform/tool topics that should never auto-route as a repo unless explicitly listed. */
export const PLATFORM_TOPICS = new Set(["roblox", "fleet", "claude", "gemini", "opencode", "blender", "chrome"]);

const SKIP_DIRS = new Set(["Work", "joblib", "signoff-1221", "uacg-watch", "node_modules", "dist", "build"]);

const COMMON_ENGLISH = new Set([
  "about", "after", "again", "agent", "agents", "anime", "audit", "between", "broken", "build", "check", "crash",
  "decide", "decided", "desktop", "doing", "episode", "failed", "files", "first", "fleet", "folder", "frame",
  "games", "harness", "highest", "improve", "improvement", "inspect", "index", "kiosk", "landing", "lessons",
  "leverage", "local", "looking", "memory", "merge", "modify", "model", "models", "order", "pages", "pixel",
  "plain", "plugin", "project", "prompt", "quick", "radar", "readme", "recent", "rename", "reply", "reverse",
  "roblox", "runs", "safety", "scheduling", "search", "sentence", "sheet", "should", "simple", "skill", "skills",
  "sprite", "start", "stops", "studio", "studios", "suggest", "system", "thing", "things", "timers", "title",
  "today", "tools", "update", "using", "variable", "video", "voxel", "where", "which", "works", "write",
]);

export const normSlug = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export const squash = (text: string): string =>
  text.toLowerCase().replace(/[\s_-]+/g, "").replace(/[^a-z0-9]/g, "");

export function phonetic(word: string): string {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!clean) return "";
  const w = clean.replace(/^kn|^gn|^pn|^wr|^ps/, (m) => m[1]!).replace(/ph/g, "f").replace(/ck/g, "k")
    .replace(/sch/g, "s").replace(/sh|ch|zh/g, "x").replace(/th/g, "t").replace(/qu/g, "kw")
    .replace(/c(?=[eiy])/g, "s").replace(/c/g, "k").replace(/z/g, "s").replace(/v/g, "f")
    .replace(/w/g, "").replace(/([a-z])\1+/g, "$1");
  return w[0]! + w.slice(1).replace(/[aeiouyh]/g, "");
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(cur[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n]!;
}

export function trigramSim(a: string, b: string): number {
  const grams = (s: string) => {
    const padded = "  " + s + " ";
    const set = new Set<string>();
    for (let i = 0; i < padded.length - 2; i++) set.add(padded.slice(i, i + 3));
    return set;
  };
  const ta = grams(a);
  const tb = grams(b);
  let inter = 0;
  for (const g of ta) if (tb.has(g)) inter++;
  return inter / Math.max(1, ta.size + tb.size - inter);
}

/** Load built-in + optional user vault `voice-aliases.json`. */
export function loadVoiceAliases(vault?: string | null): Record<string, string> {
  const out: Record<string, string> = { ...DEFAULT_VOICE_ALIASES };
  if (!vault) return out;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(vault, "voice-aliases.json"), "utf8"));
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof v === "string" && squash(k) && normSlug(v)) out[squash(k)] = normSlug(v);
      }
    }
  } catch {
    // optional file
  }
  return out;
}

/** Rewrite known spoken mishearings into canonical project names for downstream memory/search queries. */
export function normalizeVoiceText(text: string, aliases: Record<string, string> = DEFAULT_VOICE_ALIASES): string {
  return text.replace(/\b[A-Za-z][A-Za-z0-9-]{2,}\b/g, (word) => {
    const mapped = aliases[squash(word)];
    return mapped ? mapped : word;
  });
}

/** Discover actual project folders in `~/Desktop` and `~/Work/projects`. */
export function discoverWorkspaceProjects(home = os.homedir()): KnownProject[] {
  const out: KnownProject[] = [];
  for (const root of [path.join(home, "Desktop"), path.join(home, "Work", "projects")]) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(root, entry.name);
      let isDir = entry.isDirectory();
      if (!isDir && entry.isSymbolicLink()) {
        try {
          isDir = fs.statSync(full).isDirectory();
        } catch {
          isDir = false;
        }
      }
      if (isDir) out.push({ name: entry.name, path: full });
    }
  }
  return out;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ownWords = (text: string): string => text.replace(/<conversations?\b[^>]*>[\s\S]*?<\/conversations?>/gi, " ");

function matcherFor(name: string): RegExp | null {
  const chars = [...squash(name)];
  if (!chars.length) return null;
  return new RegExp("(?<!" + LETTER + ")" + chars.map(escapeRe).join("[\\s-]*") + "(?!" + LETTER + ")", "giu");
}

function namesTool(text: string, start: number, end: number): boolean {
  if (start > 0 && text[start - 1] === "/") return true;
  const after = text.slice(end);
  if (new RegExp("^[`'\"]?\\s+(?:" + TOOL_WORD + ")\\b", "i").test(after)) return true;
  const before = text.slice(Math.max(0, start - 28), start);
  if (new RegExp("\\b(?:" + CALL_VERB + ")\\s+(?:the\\s+|a\\s+|an\\s+)?$", "i").test(before)) return true;
  return /^[.,!?;:)]*\s*$/.test(after) && /\b(?:your|my|our)\s+$/i.test(before);
}

/** Match a project from plain/dictated words: Pass 1 exact whole-word -> Pass 2 voice alias -> Pass 3 strict fuzzy. */
export function matchProjectFuzzy(
  text: string,
  known: KnownProject[],
  aliases: Record<string, string> = DEFAULT_VOICE_ALIASES,
): { project: KnownProject; how: string } | null {
  if (!text?.trim() || !known.length) return null;
  const words = ownWords(text);

  // Pass 1: Exact whole-word match (earliest position wins, longest match breaks ties).
  let exact: { project: KnownProject; start: number; length: number } | null = null;
  for (const project of known) {
    const re = matcherFor(project.name);
    if (!re) continue;
    let hit: RegExpExecArray | null;
    while ((hit = re.exec(words))) {
      if (namesTool(words, hit.index, hit.index + hit[0].length)) continue;
      const start = hit.index;
      const length = hit[0].length;
      if (!exact || start < exact.start || (start === exact.start && length > exact.length)) {
        exact = { project, start, length };
      }
      break;
    }
  }
  if (exact) return { project: exact.project, how: "exact" };

  // Build slug map & token spans for alias + strict fuzzy matching.
  const bySlug = new Map<string, KnownProject>();
  for (const p of known) {
    const s = normSlug(p.name);
    if (s && !bySlug.has(s)) bySlug.set(s, p);
  }
  const tokens: Array<{ word: string; start: number; end: number }> = [];
  for (const m of words.matchAll(/[A-Za-z0-9]+/g)) {
    tokens.push({ word: m[0]!.toLowerCase(), start: m.index!, end: m.index! + m[0]!.length });
  }

  // Pass 2: Explicit voice aliases (earliest position wins, longest n-gram first).
  let aliasHit: { project: KnownProject; start: number; phrase: string; target: string } | null = null;
  for (let i = 0; i < tokens.length; i++) {
    for (let n = Math.min(3, tokens.length - i); n >= 1; n--) {
      const start = tokens[i]!.start;
      const end = tokens[i + n - 1]!.end;
      if (namesTool(words, start, end)) continue;
      const sq = tokens.slice(i, i + n).map((t) => t.word).join("");
      const target = aliases[sq];
      const proj = target ? bySlug.get(normSlug(target)) : undefined;
      if (proj && (!aliasHit || start < aliasHit.start)) {
        aliasHit = { project: proj, start, phrase: words.slice(start, end), target: target! };
        break;
      }
    }
  }
  if (aliasHit) return { project: aliasHit.project, how: `alias(${aliasHit.phrase}->${aliasHit.target})` };

  // Pass 3: Strict fuzzy Levenshtein + trigram + phonetic match on non-generic words.
  let best: { project: KnownProject; score: number; how: string } | null = null;
  for (let i = 0; i < tokens.length; i++) {
    for (let n = Math.min(3, tokens.length - i); n >= 1; n--) {
      const start = tokens[i]!.start;
      const end = tokens[i + n - 1]!.end;
      if (namesTool(words, start, end)) continue;
      const sq = tokens.slice(i, i + n).map((t) => t.word).join("");
      if (sq.length < 5 || (n === 1 && COMMON_ENGLISH.has(sq))) continue;
      const cPhon = phonetic(sq);
      for (const project of known) {
        const segs = normSlug(project.name).split("-").filter(Boolean).length;
        if (n > 1 && segs !== n) continue;
        const rsq = squash(project.name);
        if (rsq.length < 5 || PLATFORM_TOPICS.has(rsq) || Math.abs(rsq.length - sq.length) > 2) continue;
        const dist = levenshtein(sq, rsq);
        const tri = trigramSim(sq, rsq);
        const maxDist = rsq.length <= 6 ? 1 : 2;
        const phonMatch = cPhon.length >= 3 && cPhon === phonetic(rsq);
        if (dist <= maxDist && (tri >= 0.42 || phonMatch)) {
          const score = (phonMatch ? 0.35 : 0) + tri - dist * 0.15;
          if (!best || score > best.score) best = { project, score, how: `fuzzy(${sq}~${project.name})` };
        }
      }
    }
  }
  return best ? { project: best.project, how: best.how } : null;
}
