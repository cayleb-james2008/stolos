// Tier-2 local SQLite FTS5 memory & skill index (Node 26 built-in node:sqlite, zero npm deps).
// Indexes vault notes (excluding vault/archive/), all symlink-resolved skills across ~/.agents/skills
// and all 5 Fleet skills.json roots, lessons, and recent runs; provides zero-FP trivial gating,
// Stage-1 deterministic skills.json routing (with resolved project cwd), and Stage-2 strict BM25 fallback.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseFrontmatter } from "./fleet.ts";
import { loadCatalog, refPath, type Catalog } from "./picker-hints.ts";
import type { FleetEvent, SessionRec } from "./types.ts";

export type IndexKind = "vault" | "skill" | "lesson" | "run";
export type IndexHit = { id: string; kind: IndexKind; slug: string; title: string; path: string; excerpt: string; bm25: number };
export type RoutedSkill = { slug: string; path: string; source: "catalog" | "fts5"; category?: string; bm25?: number };
export type IndexStats = { docs: number; skills: number; vault: number; lessons: number; runs: number; ms: number; builtAt: number; dbPath: string };
export type IndexStore = { listSessions: (projectId?: string) => SessionRec[]; readCompactedEvents?: (id: string) => FleetEvent[] };
export type ReindexOpts = { vault: string | null; project?: string; home?: string; store?: IndexStore };

// Verified zero-FP trivial-prompt gate (full-message anchored acks <= 40 chars or simple file ops; 0 noise skills).
const TRIVIAL_ACK = /^(?:ok|okay|yes|yeah|yep|yup|no|nope|sure|thanks|thank you|thx|cool|got it|sounds good|looks good|looks fine|alright|fine|continue|go ahead|ping|test|done|wrap up|finish up)[.!?,;\s]*$/i;
const REPLY_WITH_SHORT = /^(?:reply with|say)\s+[\w"'.!?-]{1,32}[.!?\s]*$/i;
const SIMPLE_FILE_OP = /^(?:read|open|show|cat|print|rename|delete|remove|move)\s+(?:the\s+)?(?:file\s+|variable\s+|function\s+|const\s+|let\s+|var\s+)?[\w./-]+(?:\s+to\s+[\w./-]+)?(?:\s+in\s+[\w./-]+)?(?:[\s.,;]*(?:and\s+)?(?:reply|return|do not|don't|without|only|just)\b.*)?$/i;
const SUBSTANTIVE_VERB = /\b(?:add|audit|build|check|create|debug|design|edit|explain|find|fix|generate|implement|improve|inspect|install|make|merge|plan|refactor|render|review|run|search|unslop|update|upgrade|verify|write)\b/i;
const STOP_FTS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "what", "when", "where", "why", "how",
  "check", "look", "take", "make", "tell", "give", "show", "read", "reply", "plain", "sentence", "modify",
  "files", "file", "project", "title", "variable", "rename", "next", "suggest", "highest", "leverage",
  "improvement", "about", "our", "recent", "runs", "last", "run", "between", "account", "happened",
  "just", "only", "not", "does", "did", "can", "could", "would", "should", "all", "any", "its", "one", "two",
]);
const VOICE_TOKENS: Record<string, string[]> = {
  solos: ["stolos"], stolas: ["stolos"], openrail: ["open", "ro"], openrow: ["open", "ro"], apotheca: ["apotheka", "studios"], icaris: ["icarus"],
};
const BM25_SKILL_THRESHOLD = -8.0;
const EXTRA_SKILL_ROOTS = [".fx/skills", ".agents/skills", ".claude/skills", ".codex/skills", ".config/opencode/skills", ".claw/skills"];

export function isTrivialPrompt(message: string): boolean {
  const text = message.trim();
  if (!text || REPLY_WITH_SHORT.test(text) || SIMPLE_FILE_OP.test(text)) return true;
  if (text.length <= 40 && TRIVIAL_ACK.test(text) && !SUBSTANTIVE_VERB.test(text)) return true;
  return false;
}

const normSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const expand = (raw: string, home: string) => raw.replace(/^~(?=\/)/, home);
const safeRead = (file: string, max = 16_000): string | null => { try { return fs.readFileSync(file, "utf8").slice(0, max); } catch { return null; } };

function resolveSkillFile(catalog: Catalog, ref: string, home: string): string | null {
  const at = ref.indexOf(":");
  if (at <= 0) return null;
  const base = catalog.roots?.[ref.slice(0, at)];
  if (!base) return null;
  const root = expand(base, home);
  const rest = ref.slice(at + 1);
  for (const cand of [path.join(root, rest, "SKILL.md"), path.join(root, rest + ".md")]) {
    try { if (fs.statSync(cand).isFile()) return fs.realpathSync(cand); } catch {}
  }
  return null;
}

function collectSkillDir(dir: string, seen: Map<string, string>, maxDepth = 2, depth = 0): void {
  if (depth > maxDepth) return;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    let real: string;
    try { real = fs.realpathSync(path.join(dir, e.name)); if (!fs.statSync(real).isDirectory()) continue; } catch { continue; }
    const skillMd = path.join(real, "SKILL.md");
    try {
      if (fs.statSync(skillMd).isFile()) { if (!seen.has(e.name)) seen.set(e.name, skillMd); continue; }
    } catch {}
    if (depth < maxDepth) collectSkillDir(real, seen, maxDepth, depth + 1);
  }
}

export class MemoryIndex {
  private db: DatabaseSync;
  private dbPath: string;
  private meta: IndexStats;

  constructor(dbPath = ":memory:") {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, slug TEXT NOT NULL, title TEXT NOT NULL, path TEXT NOT NULL, body TEXT NOT NULL);
      CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(id UNINDEXED, kind UNINDEXED, slug, title, triggers, body, tokenize = 'porter unicode61');
    `);
    this.meta = { docs: 0, skills: 0, vault: 0, lessons: 0, runs: 0, ms: 0, builtAt: 0, dbPath };
  }

  stats(): IndexStats { return { ...this.meta }; }
  close(): void { try { this.db.close(); } catch {} }

  reindex(opts: ReindexOpts): IndexStats {
    const t0 = performance.now();
    const home = opts.home ?? os.homedir();
    const vault = opts.vault;
    const counts = { docs: 0, skills: 0, vault: 0, lessons: 0, runs: 0 };
    const insDoc = this.db.prepare("INSERT OR REPLACE INTO docs (id, kind, slug, title, path, body) VALUES (?, ?, ?, ?, ?, ?)");
    const insFts = this.db.prepare("INSERT INTO docs_fts (id, kind, slug, title, triggers, body) VALUES (?, ?, ?, ?, ?, ?)");
    const add = (id: string, kind: IndexKind, slug: string, title: string, file: string, triggers: string, body: string) => {
      insDoc.run(id, kind, slug, title, file, body);
      insFts.run(id, kind, slug.replace(/-/g, " "), title, triggers, body.slice(0, 6000));
      counts.docs++;
      if (kind === "skill") counts.skills++; else if (kind === "vault") counts.vault++; else if (kind === "lesson") counts.lessons++; else counts.runs++;
    };

    this.db.exec("BEGIN; DELETE FROM docs; DELETE FROM docs_fts;");
    try {
      // 1) Vault markdown (explicitly excludes vault/archive/) + lessons.
      if (vault && fs.existsSync(vault)) {
        const walk = (dir: string, depth = 0) => {
          if (depth > 3) return;
          let entries: fs.Dirent[];
          try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
          for (const e of entries) {
            if (e.name.startsWith(".") || (depth === 0 && e.name === "archive")) continue;
            const full = path.join(dir, e.name);
            let st: fs.Stats;
            try { st = fs.statSync(full); } catch { continue; }
            if (st.isDirectory()) walk(full, depth + 1);
            else if (st.isFile() && e.name.endsWith(".md")) {
              const text = safeRead(full, 20_000);
              if (!text) continue;
              const slug = normSlug(e.name.slice(0, -3));
              add("vault:" + path.relative(vault, full), "vault", slug, /^#\s+(.+)$/m.exec(text)?.[1]?.trim() || slug, full, "", text);
            }
          }
        };
        walk(vault);
        let n = 0;
        for (const name of ["lessons.md", "lessons-archive.md"]) {
          const lf = path.join(vault, name);
          const txt = safeRead(lf, 40_000);
          if (!txt) continue;
          for (const line of txt.split(/\r?\n/)) {
            const body = /^\s*-\s+(?:\[\d+x,\s*\d{4}-\d\d-\d\d\]\s*)?(.+?)\s*$/.exec(line)?.[1]?.trim() ?? "";
            if (body.length >= 12) add("lesson:" + ++n, "lesson", "lesson-" + n, body.slice(0, 90), lf, "", body);
          }
        }
      }

      // 2) All symlink-resolved skills across ~/.agents/skills, project roots, and all 5 skills.json roots.
      const skillMap = new Map<string, string>();
      const triggers = new Map<string, string[]>();
      for (const rel of EXTRA_SKILL_ROOTS) collectSkillDir(path.join(home, rel), skillMap, 1);
      if (opts.project) for (const rel of [".agents/skills", ".fx/skills", "skills"]) collectSkillDir(path.join(opts.project, rel), skillMap, 1);
      const catalog = loadCatalog(vault);
      if (catalog?.roots) for (const base of Object.values(catalog.roots)) collectSkillDir(expand(base, home), skillMap, 4);
      for (const cat of catalog?.categories ?? []) {
        const words = (cat.when ?? []).map((rx) => rx.replace(/\\b|\(\?:|\)|\[.*?\]|\W+/g, " ")).join(" ");
        for (const ref of cat.read ?? []) {
          const slug = ref.split(":").pop()!.split("/").pop()!;
          const resolved = resolveSkillFile(catalog!, ref, home) ?? refPath(catalog!, ref);
          if (resolved && fs.existsSync(resolved) && !skillMap.has(slug)) skillMap.set(slug, resolved);
          (triggers.get(slug) ?? (triggers.set(slug, []), triggers.get(slug)!)).push(cat.id + " " + words);
        }
      }
      for (const [slug, file] of skillMap) {
        const text = safeRead(file, 16_000);
        if (!text) continue;
        const fm = parseFrontmatter(text);
        add("skill:" + slug, "skill", slug, fm.description ? slug + ": " + fm.description.slice(0, 110) : slug, file, (triggers.get(slug) ?? []).join(" "), text);
      }

      // 3) Recent runs (optional store).
      if (opts.store) {
        const sessions = opts.store.listSessions().filter((s) => !s.hidden && !s.practice).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30);
        for (const s of sessions) {
          const evs = opts.store.readCompactedEvents?.(s.id) ?? [];
          const asked = evs.filter((e) => e.type === "user.message").map((e) => String(e.data?.text ?? "").slice(0, 400)).join(" | ");
          const body = [s.title, asked].filter(Boolean).join(" — ");
          if (body) add("run:" + s.id, "run", s.id, s.title || "Untitled run", s.id, "", body);
        }
      }
      this.db.exec("COMMIT");
    } catch (err) {
      try { this.db.exec("ROLLBACK"); } catch {}
      throw err;
    }
    this.meta = { ...counts, ms: +(performance.now() - t0).toFixed(2), builtAt: Date.now(), dbPath: this.dbPath };
    return this.stats();
  }

  search(query: string, opts: { kinds?: IndexKind[]; limit?: number; bm25Max?: number } = {}): IndexHit[] {
    const raw = (query.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []).filter((w) => !STOP_FTS.has(w));
    if (!raw.length) return [];
    const terms = new Set<string>(raw);
    for (const w of raw) for (const alias of VOICE_TOKENS[w] ?? []) terms.add(alias);
    const ftsQuery = [...terms].slice(0, 12).map((w) => `"${w.replace(/"/g, "")}"`).join(" OR ");
    if (!ftsQuery) return [];
    const limit = Math.max(1, Math.min(20, opts.limit ?? 8));
    const whereKind = opts.kinds?.length ? `AND f.kind IN (${opts.kinds.map(() => "?").join(",")})` : "";
    const sql = `SELECT f.id, f.kind, d.slug, d.title, d.path, substr(d.body, 1, 280) AS excerpt, bm25(docs_fts, 0.0, 0.0, 10.0, 5.0, 6.0, 1.0) AS rank FROM docs_fts f JOIN docs d ON d.id = f.id WHERE docs_fts MATCH ? ${whereKind} ORDER BY rank ASC LIMIT ?`;
    const rows = this.db.prepare(sql).all(ftsQuery, ...(opts.kinds ?? []), limit) as Array<{ id: string; kind: IndexKind; slug: string; title: string; path: string; excerpt: string; rank: number }>;
    return rows
      .filter((r) => opts.bm25Max === undefined || r.rank <= opts.bm25Max)
      .map((r) => ({ id: r.id, kind: r.kind, slug: r.slug, title: r.title, path: r.path, excerpt: r.excerpt.replace(/\s+/g, " ").trim(), bm25: +r.rank.toFixed(2) }));
  }

  /** Stage-1 deterministic skills.json regex rules (with resolved project cwd) + Stage-2 strict FTS5 BM25 fallback (<= -8.0). */
  routeSkills(prompt: string, opts: { project: string; vault: string | null; limit?: number; home?: string }): RoutedSkill[] {
    if (isTrivialPrompt(prompt)) return [];
    const home = opts.home ?? os.homedir();
    const limit = Math.max(1, Math.min(5, opts.limit ?? 3));
    const out: RoutedSkill[] = [];
    const seen = new Set<string>();
    const catalog = loadCatalog(opts.vault);
    if (catalog?.categories?.length) {
      const raw = prompt.slice(0, 8000);
      const cleaned = raw.replace(/https?:\/\/\S+/g, " ").replace(/(?:~|\/home\/[^/\s]+|\/usr|\/etc|\/var|\/tmp)\/[^\s)'"]+/g, " ");
      const clauses = cleaned.split(/[.!?\n]+|\s+--\s+/).map((c) => c.trim()).filter(Boolean);
      if (!clauses.length) clauses.push(cleaned);
      const matches: Array<{ hits: number; order: number; cat: NonNullable<Catalog["categories"]>[number] }> = [];
      for (const [order, cat] of catalog.categories.entries()) {
        try {
          if ((cat.not ?? []).some((p) => new RegExp(p, "i").test(raw))) continue;
          const scoped = Boolean(cat.scope_markers?.length || cat.scope_paths?.length || cat.scope_when?.length);
          if (scoped) {
            const ok = (cat.scope_markers ?? []).some((m) => fs.existsSync(path.join(opts.project, m)))
              || (cat.scope_paths ?? []).some((seg) => opts.project.toLowerCase().includes(seg.toLowerCase()))
              || (cat.scope_when ?? []).some((p) => new RegExp(p, "i").test(raw));
            if (!ok) continue;
          }
          let hits = (cat.when ?? []).filter((p) => { const rx = new RegExp(p, "i"); return clauses.some((c) => rx.test(c)); }).length;
          if ((cat.markers ?? []).some((m) => fs.existsSync(path.join(opts.project, m)))) hits++;
          if (hits > 0) matches.push({ hits, order, cat });
        } catch {}
      }
      matches.sort((a, b) => b.hits - a.hits || a.order - b.order);
      for (const { cat } of matches.slice(0, catalog.max_categories ?? 2)) {
        for (const ref of cat.read ?? []) {
          const slug = ref.split(":").pop()!.split("/").pop()!;
          if (seen.has(slug) || out.length >= limit) continue;
          seen.add(slug);
          out.push({ slug, path: resolveSkillFile(catalog, ref, home) ?? "", source: "catalog", category: cat.id });
        }
      }
    }
    if (out.length < limit) {
      for (const hit of this.search(prompt, { kinds: ["skill"], limit: limit * 2, bm25Max: BM25_SKILL_THRESHOLD })) {
        if (seen.has(hit.slug) || out.length >= limit) continue;
        seen.add(hit.slug);
        out.push({ slug: hit.slug, path: hit.path, source: "fts5", bm25: hit.bm25 });
      }
    }
    return out;
  }
}
