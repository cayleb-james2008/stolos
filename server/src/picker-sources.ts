// What the picker can offer, read from the real places: skills, project notes, lessons, past runs,
// connected tools and helper roles. Fleet's catalog words are kept as a strong hint for skills.
import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter } from "./fleet.ts";
import { isTrivialPrompt, MemoryIndex } from "./memory-index.ts";
import { catalogSkillDirs, skillAccess } from "./run/skills.ts";
import { PROFILES } from "./run/prompt.ts";
import type { Offer } from "./tool-servers/line.ts";
import type { FleetEvent, SessionRec } from "./types.ts";
import { pick, type Candidate, type Offered } from "./picker.ts";
import { ROLE_ALIAS, fleetHints, loadCatalog, mentionHints } from "./picker-hints.ts";

export { fleetHints, mentionHints };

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

type SourceCache = { key: string; at: number; candidates: Candidate[] };
const CACHE_MS = 5_000;
let sources: SourceCache | null = null;

const read = (file: string): string | null => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

function skillCandidates(project: string, vault: string | null): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const access = skillAccess(project);
  // Skills across ~/.agents/skills, legacy folders, and all 5 Fleet skills.json roots (symlink-resolved).
  const entries: Array<[string, string]> = [...access.names, ...access.legacy, ...catalogSkillDirs(vault)];
  for (const [name, dirOrFile] of entries) {
    if (seen.has(name)) continue;
    const file = dirOrFile.endsWith(".md") ? dirOrFile : path.join(dirOrFile, "SKILL.md");
    const text = read(file);
    if (text === null) continue;
    seen.add(name);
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
      const files = (d.files as Array<{ path?: unknown }>).map((f) => String(f?.path ?? "")).filter(Boolean).slice(0, 8);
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

function roleCandidates(): Candidate[] {
  return Object.entries(PROFILES).map(([name, role]) => ({
    id: "role:" + name,
    kind: "role",
    title: name,
    text: name + ": " + role.description + " " + role.prompt + " " + (role.tools ?? []).join(" ") + " " + (ROLE_ALIAS[name] ?? ""),
  }));
}

/** All candidates from the real sources, cached briefly so a run's next message is instant. */
export function loadSources(opts: PickOptions): Candidate[] {
  const serverKey = (opts.servers ?? []).map((s) => s.name + ":" + (s.offer.tools?.length ?? 0)).join(",");
  const key = JSON.stringify([opts.project, opts.vault, (opts.learned ?? []).join("\n"), opts.projectId ?? "", opts.excludeSessionId ?? "", serverKey]);
  if (!opts.fresh && sources && sources.key === key && Date.now() - sources.at < CACHE_MS) return sources.candidates;
  const skills = skillCandidates(opts.project, opts.vault);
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

let ftsCache: { key: string; at: number; index: MemoryIndex } | null = null;

function ftsIndexFor(opts: PickOptions): MemoryIndex {
  const key = opts.project + "|" + (opts.vault ?? "");
  if (!opts.fresh && ftsCache && ftsCache.key === key && Date.now() - ftsCache.at < CACHE_MS) return ftsCache.index;
  ftsCache?.index.close();
  const index = new MemoryIndex(":memory:");
  index.reindex({ vault: opts.vault, project: opts.project });
  ftsCache = { key, at: Date.now(), index };
  return index;
}

/** The picker's answer for one message from the real corpus (zero-FP trivial gate + Stage-1 catalog + Stage-2 FTS5). */
export function pickForMessage(message: string, opts: PickOptions): Offered {
  const started = performance.now();
  if (isTrivialPrompt(message)) return { query: message, items: [], ms: performance.now() - started };
  const candidates = loadSources(opts);
  const catalog = loadCatalog(opts.vault);
  const skills = candidates.filter((c) => c.kind === "skill");
  const catHints = fleetHints(catalog, opts.project, message, skills);
  const ftsHints = ftsIndexFor(opts)
    .routeSkills(message, { project: opts.project, vault: opts.vault, limit: 3 })
    .map((s) => "skill:" + s.slug);
  const hints = [...new Set([...catHints, ...ftsHints])];
  const direct = mentionHints(message, candidates);
  const offered = pick(message, candidates, { hints, direct, cacheKey: opts.project + "|" + (opts.vault ?? "") });
  offered.ms = performance.now() - started;
  return offered;
}

/** Forget the short cache (tests and tools). */
export function clearSourceCache(): void {
  sources = null;
  ftsCache?.index.close();
  ftsCache = null;
}
