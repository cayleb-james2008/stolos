// Catalog loading and strong pattern/name hints for the picker.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Candidate } from "./picker.ts";

export type Catalog = {
  max_categories?: number;
  roots?: Record<string, string>;
  categories?: Array<{
    id: string;
    name: string;
    when?: string[];
    not?: string[];
    read?: string[];
    markers?: string[];
    files?: string[];
    scope_markers?: string[];
    scope_paths?: string[];
    scope_when?: string[];
  }>;
};

export const ROLE_ALIAS: Record<string, string> = {
  scout: "find explain research investigate explore read answer questions summary summarize regroup progress goal session",
  builder: "build implement worker slice write code part",
  reviewer: "review verify audit check critique adversarial cold verification gaps compare changes",
};

const expand = (raw: string) => raw.replace(/^~(?=\/)/, os.homedir());
const read = (file: string): string | null => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

export function loadCatalog(vault: string | null): Catalog | null {
  if (!vault) return null;
  const text = read(path.join(vault, "skills.json"));
  if (!text) return null;
  try {
    return JSON.parse(text) as Catalog;
  } catch {
    return null;
  }
}

export function refPath(catalog: Catalog, ref: string): string | null {
  const at = ref.indexOf(":");
  if (at <= 0) return null;
  const root = catalog.roots?.[ref.slice(0, at)];
  if (!root) return null;
  const rest = ref.slice(at + 1);
  const base = expand(root);
  const skillMd = path.join(base, rest, "SKILL.md");
  if (fs.existsSync(skillMd)) return skillMd;
  const plainMd = path.join(base, rest + ".md");
  if (fs.existsSync(plainMd)) return plainMd;
  return skillMd;
}

/** Candidate ids whose name or title the message names outright. */
export function mentionHints(message: string, candidates: Candidate[]): string[] {
  const lower = message.toLowerCase();
  const out = new Set<string>();
  for (const c of candidates) {
    if (c.kind === "lesson") continue;
    const name = c.id.slice(c.id.indexOf(":") + 1);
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
  const bySlug = new Map<string, string>();
  for (const skill of skills) {
    bySlug.set(skill.id.slice("skill:".length), skill.id);
    if (!skill.path) continue;
    try {
      byReal.set(fs.realpathSync(skill.path), skill.id);
      byReal.set(path.dirname(fs.realpathSync(skill.path)), skill.id);
    } catch {
      // a link that broke between discovery and here
    }
  }
  const resolve = (file: string, ref: string): string | null => {
    try {
      const real = fs.realpathSync(file);
      const hit = byReal.get(real) ?? byReal.get(path.dirname(real));
      if (hit) return hit;
    } catch {
      // fall back to slug match when symlink target lives under a catalog root
    }
    const slug = ref.split(":").pop()!.split("/").pop()!;
    return bySlug.get(slug) ?? null;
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
      const id = file ? resolve(file, ref) : null;
      if (id) hints.add(id);
    }
  }
  return [...hints];
}
