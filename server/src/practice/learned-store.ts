// Disk persistence, constants, and weight/cost helpers for Learned rules.
import fs from "node:fs";
import { writePrivateFileSync } from "../util.ts";
import { loadManifests } from "./ahe-manifest.ts";
import { decayed, START_WEIGHT } from "./odds.ts";
import { loadRrsiHistory } from "./rrsi-gate.ts";
import type { Cost, Last, Pending, Retired, Rule } from "./types.ts";

export type Use = { ids: string[]; at: number };
export type Data = {
  version: 1;
  rules: Rule[];
  retired: Retired[];
  uses: Record<string, Use>;
  judged: Record<string, number>;
  days: Record<string, Cost>;
  pending: Record<string, Pending>;
  last?: Last;
};

/** At most this many rules reach an agent: of its project, and general ones. */
export const OF_PROJECT = 12;
export const GENERAL = 8;
export const DAYS_KEPT = 30;
export const DAY_MS = 86_400_000;

export const day = (): string => new Date().toLocaleDateString("sv-SE");
export const emptyData = (): Data => ({ version: 1, rules: [], retired: [], uses: {}, judged: {}, days: {}, pending: {} });

export function loadLearnedFile(file: string): Data {
  const base = emptyData();
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    // Unreadable must not turn into "nothing learned" and then be written over.
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    return base;
  }
  try {
    const read = JSON.parse(text) as Partial<Data>;
    if (read.version !== 1 || !Array.isArray(read.rules)) throw new Error("not ours");
    return {
      ...base,
      ...read,
      retired: Array.isArray(read.retired) ? read.retired : [],
      uses: read.uses && typeof read.uses === "object" ? read.uses : {},
    } as Data;
  } catch {
    fs.renameSync(file, file + ".corrupt-" + Date.now());
    return base;
  }
}

export function saveLearnedFile(file: string, data: Data): void {
  writePrivateFileSync(file + ".tmp", JSON.stringify(data, null, 2));
  fs.renameSync(file + ".tmp", file);
}

export function weightOf(rule: Rule, now = Date.now()): number {
  const weight = rule.weight ?? START_WEIGHT;
  if (rule.usedAt === undefined) return weight;
  const days = Math.floor((now - rule.usedAt) / DAY_MS);
  return days <= 0 ? weight : decayed(weight, days);
}

/** Only plain lessons go into the agent's message; a check, skill, tool or role lives in the project. */
export function isLine(rule: Rule): boolean {
  return !rule.form || rule.form === "lesson";
}

export function costOfToday(data: Data): Cost {
  return { ...(data.days[day()] ?? { sessions: 0, tokens: 0 }) };
}

export function addCost(data: Data, more: Partial<Cost>): void {
  const now = costOfToday(data);
  data.days[day()] = { sessions: now.sessions + (more.sessions ?? 0), tokens: now.tokens + (more.tokens ?? 0) };
  data.days = Object.fromEntries(Object.entries(data.days).sort().slice(-DAYS_KEPT));
}

export function markStaleFor(rules: Rule[], projectId: string, model?: { connection?: string; model?: string; effort?: string }): boolean {
  let changed = false;
  for (const rule of rules) {
    if (!isLine(rule)) continue;
    if (rule.projectId !== projectId && rule.projectId !== null) continue;
    if (!model?.model || (rule.model === model.model && (!rule.connection || !model.connection || rule.connection === model.connection))) continue;
    if (rule.staleFor?.model === model.model && rule.staleFor.connection === model.connection) continue;
    rule.staleFor = { model: model.model, ...(model.connection ? { connection: model.connection } : {}), ...(model.effort ? { effort: model.effort } : {}) };
    changed = true;
  }
  return changed;
}

export function selectForProject(ranked: Rule[], projectId: string, excludeId?: string): Rule[] {
  const all = ranked.filter((r) => !r.staleFor && isLine(r));
  return [
    ...all.filter((r) => r.projectId === projectId && r.id !== excludeId).slice(0, OF_PROJECT),
    ...all.filter((r) => r.projectId === null && r.id !== excludeId).slice(0, GENERAL),
  ];
}

export type EvolutionSummary = { active: number; promoted: number; lastRunAt?: number; manifestSha?: string };

/** Summarize active/promoted RSI artifacts and latest manifest hash for /api/learned. */
export function evolutionSummary(data: Data, dir: string): EvolutionSummary | null {
  const manifests = loadManifests(dir);
  const history = loadRrsiHistory(dir);
  const latest = manifests[0];
  const lastRunAt = Math.max(data.last?.at ?? 0, latest?.created_at ?? 0, history.at(-1)?.at ?? 0);
  if (!manifests.length && !history.length && !data.last) return null;
  const promoted = data.rules.filter((r) => r.form && r.form !== "lesson").length;
  return {
    active: data.rules.length,
    promoted,
    ...(lastRunAt ? { lastRunAt } : {}),
    ...(latest?.eval_manifest_sha256 ? { manifestSha: latest.eval_manifest_sha256 } : {}),
  };
}
