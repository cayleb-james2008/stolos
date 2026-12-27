import path from "node:path";
import type { State } from "./types.ts";

export const EMPTY_STATE: State = { version: 1, projects: [], sessions: [] };

export function nameFor(folder: string): string {
  const base = path.basename(folder);
  return base || folder;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function isWorktree(v: unknown): boolean {
  return (
    v === undefined ||
    (isRecord(v) && typeof v.path === "string" && typeof v.branch === "string" && typeof v.baseRef === "string")
  );
}

export function isValidState(raw: unknown): raw is State {
  if (!isRecord(raw) || raw.version !== 1) return false;
  if (!Array.isArray(raw.projects) || !Array.isArray(raw.sessions)) return false;
  const projectsOk = raw.projects.every(
    (p) => isRecord(p) && typeof p.id === "string" && typeof p.path === "string" && typeof p.name === "string" && typeof p.addedAt === "number",
  );
  const sessionsOk = raw.sessions.every(
    (s) =>
      isRecord(s) &&
      typeof s.id === "string" &&
      typeof s.projectId === "string" &&
      typeof s.title === "string" &&
      (s.fxSessionId === null || typeof s.fxSessionId === "string") &&
      (s.engine === undefined || typeof s.engine === "string") &&
      isWorktree(s.worktree) &&
      typeof s.createdAt === "number" &&
      typeof s.updatedAt === "number" &&
      typeof s.status === "string" &&
      typeof s.turns === "number",
  );
  const settingsOk =
    raw.settings === undefined ||
    (isRecord(raw.settings) &&
      (raw.settings.vaultPath === undefined || typeof raw.settings.vaultPath === "string") &&
      (raw.settings.intake === undefined || typeof raw.settings.intake === "boolean") &&
      (raw.settings.codeMode === undefined || typeof raw.settings.codeMode === "boolean"));
  return projectsOk && sessionsOk && settingsOk;
}
