import os from "node:os";
import path from "node:path";
import type { Store } from "../store.ts";
import type { Connections } from "../connections.ts";
import type { OpenCodeService } from "../opencode/service.ts";
import { Snapshots } from "../snapshots.ts";
import { Learned } from "../practice/learned.ts";
import { ToolServers } from "../tool-servers/servers.ts";
import type { Events } from "./events.ts";
import { Folders } from "./folders.ts";
import { defaultHooks } from "./hooks.ts";
import { Listener } from "./listener.ts";
import { recover, type ResumeTurn } from "./recover.ts";
import type { Shared } from "./shared.ts";

export type RunsOptions = {
  store: Store;
  fxPath?: string;
  fxHome?: string;
  connections?: Connections | null;
  /** His running OpenCode, whose chats are here too. */
  openCode?: OpenCodeService | null;
  idleMs?: number;
  cancelGraceMs?: number;
  steerTimeoutMs?: number;
  /** How long a run that changed nothing may look before Stolos stops it. */
  lookMs?: number;
  checkTimeoutMs?: number;
  /** His ChatGPT login file; only its expiry time is read. */
  chatgptAuth?: string;
};

export const setting = (given: number | undefined, env: string, fallback: number): number => {
  if (given !== undefined) return Math.max(0, given);
  const n = Number(process.env[env] ?? NaN);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** Assemble the dependencies shared across every Run in one daemon. */
export function buildShared(
  opts: RunsOptions,
  fxPath: string,
  events: Events,
  learned: Learned,
  watching: () => boolean,
): Shared {
  const connections = opts.connections ?? null;
  const tell = (runId: string) => (text: string) => void events.emit(runId, "notice", { text, tone: "warn" });
  const listener = new Listener(connections && ((req, res, at) => connections.proxy(req, res, { ...at, tell: tell(at.runId) })));
  const fxHome = opts.fxHome || path.join(os.homedir(), ".fx");
  return {
    learned,
    servers: new ToolServers(opts.store),
    store: opts.store,
    events,
    snapshots: new Snapshots(opts.store.dir),
    listener,
    connections,
    fxPath,
    fxHome,
    folders: new Folders(),
    chatgptAuth: opts.chatgptAuth ?? path.join(fxHome, "chatgpt-auth.json"),
    idleMs: setting(opts.idleMs, "FLEET_IDE_IDLE_MS", 10 * 60_000),
    cancelGraceMs: setting(opts.cancelGraceMs, "FLEET_IDE_CANCEL_GRACE_MS", 15_000),
    steerTimeoutMs: setting(opts.steerTimeoutMs, "FLEET_IDE_STEER_TIMEOUT_MS", 15_000),
    lookMs: setting(opts.lookMs, "FLEET_IDE_LOOK_MS", 60_000),
    checkTimeoutMs: opts.checkTimeoutMs ?? 180_000,
    watching,
    hooks: defaultHooks(),
  };
}

/** Recover open turns from the previous process; begins synchronously so stale dirs are cleared first. */
export function startRecovery(
  shared: Shared,
  resume: (info: ResumeTurn) => Promise<void>,
  onDone: () => void,
): Promise<void> {
  return recover(shared.store, shared.events, shared.snapshots, (projectId) => shared.learned.exams.trees(projectId))
    .then(async (resumes) => {
      for (const info of resumes) await resume(info).catch(() => {});
    })
    .catch((err) => {
      console.error("[fleet-ide] recovery failed:", String((err as Error)?.message || err));
      // Nothing may stay marked as working when recovery did not settle it.
      for (const s of shared.store.listSessions(undefined, true)) {
        if (s.inOpenCode || (s.status !== "running" && s.status !== "attention")) continue;
        const updated = shared.store.updateSession(s.id, { status: "idle", updatedAt: Date.now() });
        if (updated) shared.events.emit(s.id, "session.updated", { session: updated });
      }
    })
    .finally(onDone);
}
