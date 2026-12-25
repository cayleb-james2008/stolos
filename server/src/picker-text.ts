// Local text normalization, stemming, concept mapping, and hashed vector embeddings for the picker.
export const STOP = new Set([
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

export const CONCEPTS: Record<string, string[]> = {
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

const MAX_CACHE = 20_000;
const DIM = 192;

function cacheSet<T>(map: Map<string, T>, key: string, value: T): T {
  if (map.size >= MAX_CACHE && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
  return value;
}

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
  const hit = stemCache.get(part);
  return hit !== undefined ? hit : cacheSet(stemCache, part, stemLower(part));
}

export const WORD_CONCEPT = new Map<string, string[]>();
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
  const hit = pieceCache.get(tok);
  if (hit) return hit;
  const out: Array<[number, number]> = [];
  const add = (key: string, weight: number) => {
    const h = hash32(key);
    out.push([h % DIM, (h & 1 ? 1 : -1) * weight]);
  };
  add("w:" + tok, 1);
  for (const concept of conceptsOf(tok)) add("c:" + concept, 1.4);
  return cacheSet(pieceCache, tok, out);
}

export function embed(tokensIn: string[]): Float64Array {
  const vec = new Float64Array(DIM);
  for (const tok of tokensIn) for (const [at, weight] of pieces(tok)) vec[at]! += weight;
  let norm = 0;
  for (let i = 0; i < DIM; i++) norm += vec[i]! * vec[i]!;
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < DIM; i++) vec[i]! /= norm;
  return vec;
}

export function cosine(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  for (let i = 0; i < DIM; i++) dot += a[i]! * b[i]!;
  return Math.max(0, Math.min(1, dot));
}
