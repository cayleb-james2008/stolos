// One fast local picker: read a message, score the few things that fit (three at most), or nothing.
// Words are scored with BM25; meaning is scored with a local hashed vector over words and a small
// concept list. Long texts are split into overlapping chunks so their full text is searchable.
// Fleet's word patterns are passed in as strong hints.
import { makeTypoFixer } from "./picker-typo.ts";
export type PickKind = "skill" | "note" | "lesson" | "run" | "tool" | "role";
export type Candidate = {
  id: string;
  kind: PickKind;
  title: string;
  /** Where the full text is, when it is a file or a session. */
  path?: string;
  text: string;
};
export type PickItem = Candidate & {
  score: number;
  /** 0..1 word score. */
  lexical: number;
  /** 0..1 meaning score. */
  semantic: number;
  hint: boolean;
  excerpt: string;
};
export type Offered = { query: string; items: PickItem[]; ms: number };
const MAX_PICKS = 3;
const MAX_QUERY_TOKENS = 128;
const MAX_DOC_CHARS = 600_000;
const CHUNK_CHARS = 2400;
const CHUNK_OVERLAP = 200;
const STOP = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "but", "by", "can", "could", "did", "do", "does",
  "for", "from", "had", "has", "have", "he", "her", "here", "him", "his", "how", "i", "if", "in", "into",
  "is", "it", "its", "me", "my", "no", "not", "of", "on", "or", "our", "out", "please", "she", "so",
  "some", "that", "the", "their", "them", "then", "there", "these", "they", "this", "those", "to", "too",
  "up", "us", "was", "we", "were", "what", "when", "where", "which", "who", "why", "will", "with",
  "would", "you", "your", "yes", "ok", "okay", "fine", "great", "good", "thanks",
  "sure", "continue", "go", "ahead", "now", "again", "just", "very", "all", "any", "more",
  "most", "other", "than", "about", "also", "over", "after", "before", "while", "still", "make", "made",
  "its", "full", "exactly", "exact", "word", "reply", "single", "it's", "yourself",
]);
const CONCEPTS: Record<string, string[]> = {
  test: ["test", "tests", "testing", "check", "checks", "verify", "verified", "verification", "assert", "proof", "prove", "proved", "spec", "grade", "pass", "passes", "failing"],
  bug: ["bug", "bugs", "broken", "crash", "crashes", "error", "errors", "fail", "fails", "failed", "failure", "fix", "fixes", "issue", "issues", "wrong", "problem", "debug", "regression"],
  git: ["git", "commit", "commits", "branch", "merge", "diff", "push", "pull", "repo", "repository", "pr", "review", "request"],
  skill: ["skill", "skills", "workflow", "method", "playbook", "procedure", "instruction"],
  note: ["note", "notes", "vault", "memory", "remember", "context", "docs", "documentation"],
  lesson: ["lesson", "lessons", "learned", "rule", "rules", "correction", "mistake", "practice", "retro"],
  run: ["run", "runs", "session", "sessions", "history", "past", "earlier", "previous", "resume"],
  tool: ["tool", "tools", "server", "mcp", "browser", "chrome", "devtools", "automation", "script"],
  helper: ["helper", "helpers", "agent", "agents", "subagent", "scout", "builder", "reviewer", "verify", "verified", "verification", "audit", "review", "reviews", "critique", "gap", "gaps", "summary", "summarize", "regroup", "progress", "goal"],
  ui: ["ui", "screen", "menu", "hud", "button", "layout", "design", "style", "css", "frontend", "page", "component", "dialog", "popup", "look", "looks", "theme", "sidebar", "sloppy", "polish", "ugly", "indicator", "indicators", "sign", "signs", "overlay", "gauge", "scope", "grade", "quality", "better", "nicer", "appeal", "stylize", "stylized", "stylization", "scope"],
  roblox: ["roblox", "studio", "luau", "place", "rbx", "character", "characters", "rank", "skin", "mocap", "rig", "rigging", "cutscene", "avatar"],
  image: ["image", "images", "picture", "pictures", "art", "sprite", "pixel", "thumbnail", "icon", "draw", "generate", "artwork", "card", "style", "styles"],
  video: ["video", "animation", "motion", "clip", "clips", "film", "kling", "render", "trailer", "ad", "ads", "commercial", "gif", "gifs", "mocap"],
  model3d: ["3d", "model", "mesh", "blender", "voxel", "geometry", "asset", "object"],
  web: ["website", "site", "landing", "marketing", "portfolio", "web", "app"],
  security: ["security", "secret", "secrets", "key", "keys", "auth", "token", "password", "credential", "input", "untrusted", "permission"],
  release: ["release", "publish", "deploy", "version", "changelog", "tag", "ship", "launch"],
  architecture: ["architecture", "module", "modules", "refactor", "deep", "seam", "interface", "structure"],
  build: ["build", "compile", "lint", "format", "typecheck", "bundle", "install"],
  game: ["game", "games", "player", "players", "level", "boss", "mechanic", "shop", "ads", "monetization", "swarm", "card", "cards", "pack", "packs", "snipe", "rarity", "rare", "voxel"],
  audio: ["audio", "sound", "music", "voice"],
  plan: ["plan", "planning", "tickets", "todo", "roadmap", "next", "steps"],
  trading: ["trade", "trading", "trader", "vest", "kalshi", "spx", "ndx", "edge", "edges", "portfolio", "profit", "drawdown", "broker", "order", "flow", "market", "markets", "position", "positions", "backtest", "holdout", "index", "stocks", "blocked", "paper", "budget", "daily", "hourly"],
};
function stemLower(w: string): string {
  if (w.length > 4) {
    if (w.endsWith("ies")) w = w.slice(0, -3) + "y";
    else if (w.endsWith("ing")) w = w.slice(0, -3);
    else if (w.endsWith("ed")) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith("es")) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  } else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}
export function stem(word: string): string {
  return stemLower(word.toLowerCase());
}
const stemCache = new Map<string, string>();
function stemToken(part: string): string {
  let out = stemCache.get(part);
  if (out === undefined) {
    out = stemLower(part);
    stemCache.set(part, out);
  }
  return out;
}
const WORD_CONCEPT = new Map<string, string[]>();
for (const [concept, words] of Object.entries(CONCEPTS)) {
  for (const word of words) {
    const key = stem(word);
    const list = WORD_CONCEPT.get(key) ?? [];
    if (!list.includes(concept)) list.push(concept);
    WORD_CONCEPT.set(key, list);
  }
}
/** Words worth matching, stemmed. Follow-up words such as "yes" and "continue" drop out. */
export function tokens(text: string): string[] {
  const out: string[] = [];
  const lower = text.toLowerCase();
  const re = /[a-z0-9]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(lower)) !== null) {
    const part = m[0];
    if (part.length < 2 || STOP.has(part)) continue;
    const s = stemToken(part);
    if (s.length >= 2 && !STOP.has(s)) out.push(s);
  }
  return out;
}
export function conceptsOf(tok: string): string[] {
  return WORD_CONCEPT.get(tok) ?? WORD_CONCEPT.get(stem(tok)) ?? [];
}
const DIM = 192;
function hash32(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
const pieceCache = new Map<string, Array<[number, number]>>();
function pieces(tok: string): Array<[number, number]> {
  let out = pieceCache.get(tok);
  if (out) return out;
  out = [];
  const add = (key: string, weight: number) => {
    const h = hash32(key);
    out!.push([h % DIM, (h & 1 ? 1 : -1) * weight]);
  };
  add("w:" + tok, 1);
  for (const concept of conceptsOf(tok)) add("c:" + concept, 1.4);
  pieceCache.set(tok, out);
  return out;
}
function embed(tokensIn: string[]): Float64Array {
  const vec = new Float64Array(DIM);
  for (const tok of tokensIn) for (const [at, weight] of pieces(tok)) vec[at]! += weight;
  let norm = 0;
  for (let i = 0; i < DIM; i++) norm += vec[i]! * vec[i]!;
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < DIM; i++) vec[i]! /= norm;
  return vec;
}
function cosine(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  for (let i = 0; i < DIM; i++) dot += a[i]! * b[i]!;
  return Math.max(0, Math.min(1, dot));
}
type Indexed = {
  candidate: Candidate;
  chunk: string;
  tf: Map<string, number>;
  len: number;
  vec: Float64Array;
};
type Index = {
  candidates: Candidate[];
  cacheKey?: string;
  docs: Indexed[];
  idf: Map<string, number>;
  avgLen: number;
};
const cache = new Map<string, Index>();
function tokenText(text: string): string {
  return text.length > MAX_DOC_CHARS ? text.slice(0, MAX_DOC_CHARS) : text;
}
function textChunks(text: string): string[] {
  const full = tokenText(text);
  if (full.length <= CHUNK_CHARS) return [full];
  const out: string[] = [];
  for (let i = 0; i < full.length; i += CHUNK_CHARS - CHUNK_OVERLAP) {
    out.push(full.slice(i, i + CHUNK_CHARS));
    if (i + CHUNK_CHARS >= full.length) break;
  }
  return out;
}
function buildIndex(candidates: Candidate[], cacheKey?: string): Index {
  if (cacheKey) {
    const hit = cache.get(cacheKey);
    if (hit && hit.candidates === candidates && cacheKey === hit.cacheKey) return hit;
  }
  const docs: Indexed[] = [];
  for (const candidate of candidates) {
    const title = tokens(candidate.title);
    // The title counts four times, so a name match is not lost in a long body.
    const titled = [...title, ...title, ...title, ...title];
    for (const chunk of textChunks(candidate.text)) {
      const all = [...titled, ...tokens(chunk)];
      const tf = new Map<string, number>();
      for (const tok of all) tf.set(tok, (tf.get(tok) ?? 0) + 1);
      docs.push({ candidate, chunk, tf, len: all.length, vec: embed(all) });
    }
  }
  const df = new Map<string, number>();
  for (const doc of docs) for (const tok of doc.tf.keys()) df.set(tok, (df.get(tok) ?? 0) + 1);
  const idf = new Map<string, number>();
  const n = Math.max(1, docs.length);
  for (const [tok, count] of df) idf.set(tok, Math.log(1 + (n - count + 0.5) / (count + 0.5)));
  const avgLen = docs.length ? docs.reduce((sum, d) => sum + d.len, 0) / docs.length : 1;
  const index = { candidates, cacheKey, docs, idf, avgLen: Math.max(1, avgLen) };
  if (cacheKey) cache.set(cacheKey, index);
  return index;
}
/** Forget built indexes (tests and tools). */
export function clearIndexCache(): void {
  cache.clear();
}
const REQUEST = /\b(?:add|apply|ask|audit|build|change|check|choose|create|delete|design|download|draw|edit|explain|find|fix|generate|give|grade|have|help|implement|improve|install|keep|limit|list|look|make|move|open|polish|pull|push|put|redo|redraw|refactor|remove|rename|render|replace|restyle|review|run|save|set|setup|show|start|stop|stylize|switch|test|try|turn|update|upgrade|use|verify|write|get|why|what|how|where|which|who|when|is|are|did|does|can|could|should)\w*/i;
const FOLLOW = /^(?:yes|yeah|yep|yup|yesz|no|nope|ok|okay|sure|continue|cont|go|also|and|so|but|only|its|it'?s|just|alright|fine|looks|sounds|great|nice|perfect|thanks|do it|same|here|okie|wrap up|finish up|done)\b/i;
/** A short answer to the last message, a ping, or a fragment that asks for nothing new. */
export function isFollowUp(message: string): boolean {
  const text = message.trim();
  if (!text) return true;
  if (/^reply with\b/i.test(text)) return true;
  if (/^(?:did you (?:not )?(?:get|see|read|hear)|are you (?:getting|reading)) my\b/i.test(text)) return true;
  const toks = tokens(text.replace(/https?:\/\/\S+/g, " "));
  if (FOLLOW.test(text)) {
    if (toks.length > 5 && REQUEST.test(text)) return false;
    return true;
  }
  if (/^\w+ing\b/i.test(text) && !REQUEST.test(text)) return true;
  if (/^[^.!?]+[.!]$/.test(text) && toks.length <= 3 && !REQUEST.test(text)) return true;
  return false;
}
const conceptWords = [...WORD_CONCEPT.keys()].filter((k) => k.length >= 4);
const fixTypo = makeTypoFixer(conceptWords, (tok) => conceptsOf(tok).length > 0);
/** Scores candidates for one message. `direct` are named things, `hints` are Fleet's pattern hints. */
export function pick(query: string, candidates: Candidate[], opts: { hints?: string[]; direct?: string[]; max?: number; cacheKey?: string } = {}): Offered {
  const started = performance.now();
  const max = Math.max(1, Math.min(MAX_PICKS, opts.max ?? MAX_PICKS));
  const clean = query.replace(/https?:\/\/\S+/g, " ");
  const qTokens = tokens(clean).slice(0, MAX_QUERY_TOKENS);
  if (isFollowUp(query) || !qTokens.length || !candidates.length) return { query, items: [], ms: performance.now() - started };
  const index = buildIndex(candidates, opts.cacheKey);
  for (let i = 0; i < qTokens.length; i++) qTokens[i] = fixTypo(qTokens[i]!);
  const qVec = embed(qTokens);
  const hintSet = new Set(opts.hints ?? []);
  const directSet = new Set(opts.direct ?? []);
  const qCounts = new Map<string, number>();
  for (const tok of qTokens) qCounts.set(tok, (qCounts.get(tok) ?? 0) + 1);
  const k1 = 1.2;
  const b = 0.5;
  const scored: PickItem[] = [];
  const onlyOne = qCounts.size <= 1;
  for (const doc of index.docs) {
    let raw = 0;
    let matched = 0;
    for (const [tok, count] of qCounts) {
      const freq = doc.tf.get(tok) ?? 0;
      if (!freq) continue;
      matched++;
      const idf = index.idf.get(tok) ?? 0;
      const norm = 1 - b + b * (doc.len / index.avgLen);
      raw += count * idf * ((freq * (k1 + 1)) / (freq + k1 * norm));
    }
    const lexical = raw > 0 ? raw / (raw + 16) : 0;
    const semantic = cosine(qVec, doc.vec);
    const id = doc.candidate.id;
    const path = doc.candidate.path ?? "";
    const direct = directSet.has(id) || (path !== "" && directSet.has(path)) || directSet.has(doc.candidate.title);
    const pattern = hintSet.has(id) || (path !== "" && hintSet.has(path)) || hintSet.has(doc.candidate.title);
    const hint = direct || pattern;
    // A wide project note matches many words by its size alone; a skill that fits must still win.
    let score = 0.55 * lexical + 0.45 * semantic + (direct ? 0.5 : pattern ? 0.14 : 0);
    if (doc.candidate.kind === "note") score *= 0.9;
    if (!hint) {
      if (lexical < 0.12 && semantic < 0.24) continue;
      if (onlyOne && !doc.tf.has([...qCounts.keys()][0]!) && lexical < 0.25) continue;
      if (onlyOne && matched) {
        const titleTokens = new Set(tokens(doc.candidate.title));
        if (!titleTokens.has([...qCounts.keys()][0]!) && semantic < 0.5) continue;
      }
    }
    if (score < 0.12) continue;
    const text = doc.chunk.replace(/\s+/g, " ").trim();
    const excerpt = text.length > 320 ? text.slice(0, 319).trimEnd() + "…" : text;
    scored.push({ ...doc.candidate, score, lexical, semantic, hint, excerpt });
  }
  scored.sort((a, b2) => b2.score - a.score || a.kind.localeCompare(b2.kind) || a.id.localeCompare(b2.id));
  const items: PickItem[] = [];
  const seen = new Set<string>();
  let notes = 0;
  for (const item of scored) {
    if (seen.has(item.id)) continue;
    if (item.kind === "note" && notes >= 1) continue;
    seen.add(item.id);
    if (item.kind === "note") notes++;
    items.push(item);
    if (items.length >= max) break;
  }
  return { query, items, ms: performance.now() - started };
}
/** One compact note beside the message. Empty when nothing fits. */
export function pickerNote(offered: Offered): string {
  if (!offered.items.length) return "";
  const lines = offered.items.map((item) => {
    const where = item.path ? " (" + item.path + ")" : "";
    const why = item.hint ? "pattern" : "match";
    return "- [" + item.kind + "] " + item.title + where + " — " + item.excerpt + " [" + why + "]";
  });
  return "[Stolos, not the user] PICKED FOR THIS MESSAGE (at most three; open and use what fits, ignore what does not):\n" + lines.join("\n");
}
