// What the picker can offer, read from the real places: skills, project notes, lessons, past runs,
// connected tools and helper roles. Fleet's catalog words are kept as a strong hint for skills.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseFrontmatter } from "./fleet.ts";
import { skillAccess } from "./run/skills.ts";
import { PROFILES } from "./run/prompt.ts";
import type { Offer } from "./tool-servers/line.ts";
import type { FleetEvent, SessionRec } from "./types.ts";
import { pick, type Candidate, type Offered } from "./picker.ts";
export type PickStore = {
  listSessions(projectId?: string): SessionRec[];
  readCompactedEvents?: (id: string) => FleetEvent[];
  readEvents?: (id: string, limit?: number) => FleetEvent[];
};
export type PickOptions = {
  project: string;
  vault: string | null;
  /** Learned rules (practice) that are in force for this project. */
  learned?: string[];
  store?: PickStore;
  projectId?: string;
  excludeSessionId?: string;
  servers?: { name: string; offer: Offer }[];
  /** Skip the short in-memory source cache. */
  fresh?: boolean;
};
type Catalog = {
  max_categories?: number;
  roots?: Record<string, string>;
  categories?: Array<{ id: string; name: string; when?: string[]; not?: string[]; read?: string[]; markers?: string[]; files?: string[]; scope_markers?: string[]; scope_paths?: string[]; scope_when?: string[] }>;
};
type SourceCache = { key: string; at: number; candidates: Candidate[] };
const CACHE_MS = 5_000;
let sources: SourceCache | null = null;
const homeDir = () => os.homedir();
const expand = (raw: string) => raw.replace(/^~(?=\/)/, homeDir());
const read = (file: string): string | null => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
};
function skillCandidates(project: string): Candidate[] {
  const out: Candidate[] = [];
  const access = skillAccess(project);
  // Skills in old folders that fx no longer reads are still offered here, with their full text and path.
  for (const [name, dir] of [...access.names, ...access.legacy]) {
    const file = path.join(dir, "SKILL.md");
    const text = read(file);
    if (text === null) continue;
    const fm = parseFrontmatter(text);
    const title = fm.description ? name + ": " + fm.description.slice(0, 90) : name;
    out.push({ id: "skill:" + name, kind: "skill", title, path: file, text: text + "\n" + (fm.description ?? "") });
  }
  return out;
}
function noteCandidates(vault: string | null): Candidate[] {
  if (!vault) return [];
  const dir = path.join(vault, "projects");
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  } catch {
    return [];
  }
  const out: Candidate[] = [];
  for (const file of files) {
    const full = path.join(dir, file);
    const text = read(full);
    if (text === null) continue;
    const fm = parseFrontmatter(text);
    const slug = file.slice(0, -3);
    out.push({ id: "note:" + slug, kind: "note", title: fm.name || slug, path: full, text });
  }
  return out;
}
function lessonCandidates(vault: string | null, learned: string[]): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  let n = 0;
  // lessons.md is capped by Fleet; the ones it pushes out stay in lessons-archive.md for the picker.
  for (const name of ["lessons.md", "lessons-archive.md"]) {
    const file = vault ? path.join(vault, name) : null;
    const text = file ? read(file) : null;
    if (!text) continue;
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*-\s+(?:\[\d+x,\s*\d{4}-\d\d-\d\d\]\s*)?(.+?)\s*$/.exec(line);
      if (!m) continue;
      const body = m[1]!.trim();
      if (body.length < 12 || seen.has(body)) continue;
      seen.add(body);
      n++;
      out.push({ id: "lesson:vault:" + n, kind: "lesson", title: body.slice(0, 80), path: file ?? undefined, text: body });
    }
  }
  learned.forEach((rule, i) => {
    if (rule.trim()) out.push({ id: "lesson:learned:" + (i + 1), kind: "lesson", title: rule.slice(0, 80), text: rule });
  });
  return out;
}
function eventText(events: FleetEvent[]): string {
  const parts: string[] = [];
  for (const ev of events) {
    const d = ev.data || {};
    if (ev.type === "user.message" && typeof d.text === "string") parts.push(String(d.text).slice(0, 600));
    else if (ev.type === "result") parts.push([d.word, d.line].filter(Boolean).join(": "));
    else if (ev.type === "changes" && Array.isArray(d.files)) {
      const files = (d.files as any[]).map((f) => String(f?.path ?? "")).filter(Boolean).slice(0, 8);
      if (files.length) parts.push("changed " + files.join(", "));
    }
    if (parts.join(" ").length > 3000) break;
  }
  return parts.join(" | ").slice(0, 3000);
}
function runCandidates(opts: PickOptions): Candidate[] {
  if (!opts.store) return [];
  let sessions: SessionRec[] = [];
  try {
    sessions = opts.store.listSessions(opts.projectId);
  } catch {
    return [];
  }
  const out: Candidate[] = [];
  const chosen = sessions
    .filter((s) => s.id !== opts.excludeSessionId && !s.hidden && !s.practice && (!opts.projectId || s.projectId === opts.projectId))
    .sort((a, b) => (b.updatedAt - a.updatedAt) || a.id.localeCompare(b.id))
    .slice(0, 20);
  for (const session of chosen) {
    let events: FleetEvent[] = [];
    try {
      events = (opts.store.readCompactedEvents?.(session.id) ?? opts.store.readEvents?.(session.id, 200) ?? []) as FleetEvent[];
    } catch {
      events = [];
    }
    const title = session.title || "Untitled run";
    const text = [title, eventText(events)].filter(Boolean).join(" | ");
    out.push({ id: "run:" + session.id, kind: "run", title: title.slice(0, 90), path: session.id, text });
  }
  return out;
}
/** Small tools and helper roles a proved lesson became, kept in the project's own .stolos folder. */
function projectFormCandidates(project: string): Candidate[] {
  const out: Candidate[] = [];
  for (const [dir, kind] of [[".stolos/tools", "tool"], [".stolos/roles", "role"]] as const) {
    let files: string[] = [];
    try {
      files = fs.readdirSync(path.join(project, dir)).filter((f) => /\.(sh|md)$/.test(f)).sort();
    } catch {
      continue;
    }
    for (const file of files) {
      const full = path.join(project, dir, file);
      const text = read(full);
      if (!text) continue;
      const heading = text.split(/\r?\n/).find((l) => l.startsWith("# "))?.slice(2).trim();
      const name = file.replace(/\.[^.]+$/, "");
      out.push({ id: kind + ":" + name, kind, title: (kind + ": " + (heading || name)).slice(0, 90), path: full, text });
    }
  }
  return out;
}

function toolCandidates(servers: PickOptions["servers"]): Candidate[] {
  const out: Candidate[] = [];
  for (const server of servers ?? []) {
    const title = server.name[0]!.toUpperCase() + server.name.slice(1).replace(/[-_]+/g, " ");
    const lines = (server.offer.tools ?? []).map((tool) => tool.name + (tool.description ? ": " + String(tool.description) : ""));
    const instructions = server.offer.instructions ? "\n" + server.offer.instructions : "";
    out.push({ id: "tool:" + server.name, kind: "tool", title, text: [title, server.name, ...lines].join("\n") + instructions });
  }
  return out;
}
const ROLE_ALIAS: Record<string, string> = {
  scout: "find explain research investigate explore read answer questions summary summarize regroup progress goal session",
  builder: "build implement worker slice write code part",
  reviewer: "review verify audit check critique adversarial cold verification gaps compare changes",
};
function roleCandidates(): Candidate[] {
  return Object.entries(PROFILES).map(([name, role]) => ({
    id: "role:" + name,
    kind: "role",
    title: name,
    text: name + ": " + role.description + " " + role.prompt + " " + (role.tools ?? []).join(" ") + " " + (ROLE_ALIAS[name] ?? ""),
  }));
}
function loadCatalog(vault: string | null): Catalog | null {
  if (!vault) return null;
  const text = read(path.join(vault, "skills.json"));
  if (!text) return null;
  try {
    return JSON.parse(text) as Catalog;
  } catch {
    return null;
  }
}
function refPath(catalog: Catalog, ref: string): string | null {
  const at = ref.indexOf(":");
  if (at <= 0) return null;
  const root = catalog.roots?.[ref.slice(0, at)];
  if (!root) return null;
  return path.join(expand(root), ref.slice(at + 1), "SKILL.md");
}
/** Candidate ids whose name or title the message names outright. */
export function mentionHints(message: string, candidates: Candidate[]): string[] {
  const lower = message.toLowerCase();
  const out = new Set<string>();
  for (const c of candidates) {
    if (c.kind === "lesson") continue;
    let name = c.id.slice(c.id.indexOf(":") + 1);
    if (c.kind === "role") {
      const words = (ROLE_ALIAS[name] ?? "").split(" ").filter((w) => w.length > 3);
      const hits = words.filter((w) => new RegExp("(?:^|[^a-z])" + w + "(?:$|[^a-z])", "i").test(lower)).length;
      if (hits >= 3) out.add(c.id);
      continue;
    }
    if (c.kind === "note") {
      if (!name.includes("-") || name.length < 7) continue;
      const test = (raw: string) => new RegExp("(?:^|[^a-z0-9])" + raw.replace(/-/g, "[- ]?") + "(?:$|[^a-z0-9])", "i").test(lower);
      const strip = name.replace(/^untitled-/, "");
      if (test(name) || (strip !== name && test(strip))) out.add(c.id);
      continue;
    }
    if (c.kind === "run") {
      const title = c.title.toLowerCase();
      if (title.length >= 8 && lower.includes(title)) out.add(c.id);
      continue;
    }
    if (name.length < 2) continue;
    const phrase = name.replace(/[-_]+/g, "[-_ ]?");
    if (new RegExp("(?:^|[^a-z0-9])" + phrase + "(?:$|[^a-z0-9])", "i").test(lower)) out.add(c.id);
  }
  return [...out];
}
/** Skill candidate ids that Fleet's word patterns point at for this message. */
export function fleetHints(catalog: Catalog | null, project: string, message: string, skills: Candidate[]): string[] {
  if (!catalog?.categories?.length) return [];
  const hints = new Set<string>();
  const byReal = new Map<string, string>();
  for (const skill of skills) {
    if (!skill.path) continue;
    try {
      byReal.set(fs.realpathSync(skill.path), skill.id);
      byReal.set(path.dirname(fs.realpathSync(skill.path)), skill.id);
    } catch {
      // a link that broke between discovery and here
    }
  }
  const resolve = (file: string): string | null => {
    try {
      return byReal.get(fs.realpathSync(file)) ?? byReal.get(path.dirname(fs.realpathSync(file))) ?? null;
    } catch {
      return null;
    }
  };
  // An explicit /name or path to SKILL.md is the strongest hint there is.
  const stripped = message.trim();
  const slash = /^\/([\w-]+)(?=$|\s|[,.:;!?](?:\s|$))/.exec(stripped);
  if (slash) {
    const id = skills.find((s) => s.id === "skill:" + slash[1])?.id;
    if (id) hints.add(id);
  }
  for (const m of message.matchAll(/(?:~|\/home\/[^/\s]+)?\/[^\s)'"]*?\/skills\/([A-Za-z0-9._-]+)/g)) {
    const id = skills.find((s) => s.id === "skill:" + m[1])?.id;
    if (id) hints.add(id);
  }
  const raw = message.slice(0, 8000);
  const cleaned = raw.replace(/https?:\/\/\S+/g, " ").replace(/(?:~|\/home\/[^/\s]+|\/usr|\/etc|\/var|\/tmp)\/[^\s)'"]+/g, " ");
  const clauses = cleaned.split(/[.!?\n]+|\s+--\s+/).map((c) => c.trim()).filter(Boolean);
  if (!clauses.length) clauses.push(cleaned);
  const matches: Array<{ hits: number; here: boolean; order: number; category: NonNullable<Catalog["categories"]>[number] }> = [];
  for (const [order, category] of catalog.categories!.entries()) {
    try {
      if ((category.not ?? []).some((p) => new RegExp(p, "i").test(raw))) continue;
      const scoped = Boolean(category.scope_markers?.length || category.scope_paths?.length || category.scope_when?.length);
      if (scoped) {
        const ok =
          (category.scope_markers ?? []).some((name) => fs.existsSync(path.join(project, name))) ||
          (category.scope_paths ?? []).some((seg) => project.toLowerCase().includes(seg.toLowerCase())) ||
          (category.scope_when ?? []).some((p) => new RegExp(p, "i").test(raw));
        if (!ok) continue;
      }
      let hits = (category.when ?? []).filter((p) => {
        const rx = new RegExp(p, "i");
        return clauses.some((clause) => rx.test(clause));
      }).length;
      if ((category.markers ?? []).some((name) => fs.existsSync(path.join(project, name)))) hits += 1;
      if (!hits) continue;
      const here = (category.files ?? []).some((glob) => {
        try {
          return fs.readdirSync(project).some((name) => new RegExp("^" + glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$").test(name));
        } catch {
          return false;
        }
      });
      matches.push({ hits, here, order, category });
    } catch {
      // a bad pattern in the catalog is skipped, never breaks the picker
    }
  }
  matches.sort((a, b) => b.hits - a.hits || Number(b.here) - Number(a.here) || a.order - b.order);
  const max = catalog.max_categories ?? 3;
  for (const { category } of matches.slice(0, max)) {
    for (const ref of category.read ?? []) {
      const file = refPath(catalog, ref);
      const id = file ? resolve(file) : null;
      if (id) hints.add(id);
    }
  }
  return [...hints];
}
/** All candidates from the real sources, cached briefly so a run's next message is instant. */
export function loadSources(opts: PickOptions): Candidate[] {
  const serverKey = (opts.servers ?? []).map((s) => s.name + ":" + (s.offer.tools?.length ?? 0)).join(",");
  const key = JSON.stringify([opts.project, opts.vault, (opts.learned ?? []).join("\n"), opts.projectId ?? "", opts.excludeSessionId ?? "", serverKey]);
  if (!opts.fresh && sources && sources.key === key && Date.now() - sources.at < CACHE_MS) return sources.candidates;
  const skills = skillCandidates(opts.project);
  const candidates = [
    ...skills,
    ...noteCandidates(opts.vault),
    ...lessonCandidates(opts.vault, opts.learned ?? []),
    ...runCandidates(opts),
    ...projectFormCandidates(opts.project),
    ...toolCandidates(opts.servers),
    ...roleCandidates(),
  ];
  sources = { key, at: Date.now(), candidates };
  return candidates;
}
/** The picker's answer for one message from the real corpus. */
export function pickForMessage(message: string, opts: PickOptions): Offered {
  const started = performance.now();
  const candidates = loadSources(opts);
  const catalog = loadCatalog(opts.vault);
  const skills = candidates.filter((c) => c.kind === "skill");
  const hints = fleetHints(catalog, opts.project, message, skills);
  const direct = mentionHints(message, candidates);
  const offered = pick(message, candidates, { hints, direct, cacheKey: opts.project + "|" + (opts.vault ?? "") });
  offered.ms = performance.now() - started;
  return offered;
}
/** Forget the short cache (tests and tools). */
export function clearSourceCache(): void {
  sources = null;
}
