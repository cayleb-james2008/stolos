import fs from "node:fs";
import { isSecretWorkspaceRoot, writePrivateFileSync } from "./util.ts";
import type { State } from "./types.ts";
import { EMPTY_STATE, isValidState } from "./store-schema.ts";

export const SAVE_DEBOUNCE_MS = 120;
const SAVE_RETRY_MAX_MS = 2000;

export function quarantineState(statePath: string): void {
  try {
    fs.renameSync(statePath, statePath + ".corrupt-" + Date.now());
  } catch {
    // the broken file stays in place; nothing is deleted
  }
}

export function loadStateFile(statePath: string): State {
  let text: string | null = null;
  try {
    text = fs.readFileSync(statePath, "utf8");
  } catch (err) {
    // Only a missing state file means empty state. A permission or I/O error must stop
    // startup so an empty state cannot be saved over the owner's existing file.
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
    text = null;
  }
  if (text === null) return structuredClone(EMPTY_STATE);
  try {
    const raw: unknown = JSON.parse(text);
    if (isValidState(raw)) {
      // Never load a workspace root that is equal to or inside a secret directory, including
      // one that now resolves there through a symlink. Drop such projects and their sessions
      // from memory without touching user files; the state file is left for the owner.
      const projects = raw.projects.filter((p) => !isSecretWorkspaceRoot(p.path));
      const projectIds = new Set(projects.map((p) => p.id));
      const sessions = raw.sessions.filter((s) => projectIds.has(s.projectId) || s.noProject === true);
      return {
        version: 1,
        projects,
        sessions,
        ...(raw.settings ? { settings: { ...raw.settings } } : {}),
      };
    }
    quarantineState(statePath);
  } catch {
    quarantineState(statePath);
  }
  return structuredClone(EMPTY_STATE);
}

/** Debounced atomic state writer with bounded retry backoff on transient fs errors. */
export class StateSaver {
  private statePath: string;
  private read: () => State;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private saveRetryMs = SAVE_DEBOUNCE_MS;

  constructor(statePath: string, read: () => State) {
    this.statePath = statePath;
    this.read = read;
  }

  reset(): void {
    this.dirty = false;
    this.saveRetryMs = SAVE_DEBOUNCE_MS;
  }

  saveNow(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.dirty = true;
    try {
      const tmp = this.statePath + ".tmp";
      writePrivateFileSync(tmp, JSON.stringify(this.read(), null, 2));
      fs.renameSync(tmp, this.statePath);
      try {
        fs.chmodSync(this.statePath, 0o600);
      } catch {
        // The temp file was 0600; chmod is a best-effort safeguard.
      }
      this.reset();
    } catch (err) {
      // A transient fs error (disk full, read-only data dir) must not kill the daemon from the
      // save timer; in-memory state stays dirty and retries with bounded backoff.
      console.error("[fleet-ide] state save failed: " + String((err as Error).message || err));
      this.scheduleRetry();
    }
  }

  private scheduleRetry(): void {
    if (!this.dirty || this.saveTimer) return;
    const delay = this.saveRetryMs;
    this.saveRetryMs = Math.min(this.saveRetryMs * 2, SAVE_RETRY_MAX_MS);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, delay);
    this.saveTimer.unref?.();
  }

  schedule(): void {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveRetryMs = SAVE_DEBOUNCE_MS;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, SAVE_DEBOUNCE_MS);
    this.saveTimer.unref?.();
  }
}
