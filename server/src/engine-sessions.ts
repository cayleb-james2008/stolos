import { sanitizeCaps } from "./tools.ts";
import { uid } from "./util.ts";
import type { Store } from "./store.ts";
import type { ConfigOption, SessionRec } from "./types.ts";
import type { Runtime } from "./engine-types.ts";
import type { EngineEmit } from "./engine-recovery.ts";

export type SessionCtx = {
  store: Store;
  closingSessions: Set<string>;
  tick: () => number;
  runtimeFor: (rec: SessionRec) => Runtime;
  dropRuntime: (sessionId: string) => void;
  spawnRuntime: (rt: Runtime, resume: boolean) => Promise<void>;
  scheduleIdle: (rt: Runtime) => void;
  isDisposed: () => boolean;
  emit: EngineEmit;
};

export async function createSession(
  ctx: SessionCtx,
  projectId: string,
): Promise<{ session: SessionRec; configOptions: ConfigOption[] }> {
  const project = ctx.store.getProject(projectId);
  if (!project) throw new Error("Unknown project");
  const now = ctx.tick();
  const rec: SessionRec = {
    id: uid("ses"),
    projectId,
    fxSessionId: null,
    title: "Untitled run",
    createdAt: now,
    updatedAt: now,
    status: "idle",
    mode: "ask",
    turns: 0,
  };
  ctx.store.addSession(rec);
  const rt = ctx.runtimeFor(rec);
  rt.creating = true;
  try {
    await ctx.spawnRuntime(rt, false);
  } catch (err) {
    if (ctx.isDisposed()) throw err;
    rt.creating = false;
    ctx.dropRuntime(rec.id);
    ctx.emit(rec.id, "session.error", { message: String((err as Error).message || err) });
    ctx.store.removeSession(rec.id);
    throw err;
  }
  if (ctx.isDisposed()) throw new Error("Engine is shutting down");
  rt.creating = false;
  const fresh = ctx.store.getSession(rec.id)!;
  ctx.emit(rec.id, "session.created", {
    session: fresh,
    configOptions: rt.configOptions,
    capabilities: sanitizeCaps(rt.capabilities),
  });
  return { session: fresh, configOptions: rt.configOptions };
}

export async function ensureRuntime(ctx: SessionCtx, sessionId: string): Promise<Runtime> {
  const rec = ctx.store.getSession(sessionId);
  if (!rec) throw new Error("Unknown session " + sessionId);
  if (ctx.closingSessions.has(sessionId)) throw Object.assign(new Error("Session is being removed"), { status: 409 });
  const rt = ctx.runtimeFor(rec);
  if (rt.connecting) await rt.connecting;
  if (rt.conn && !rt.conn.exited) return rt;
  if (!rt.fxSessionId && rec.fxSessionId) rt.fxSessionId = rec.fxSessionId;
  await ctx.spawnRuntime(rt, Boolean(rt.fxSessionId));
  return rt;
}

/** Attach (resume) an existing stored session to a fresh fx process. Used when reopening after a restart. */
export async function attachSession(
  ctx: SessionCtx,
  sessionId: string,
): Promise<{ ok: boolean; configOptions?: ConfigOption[] }> {
  const rec = ctx.store.getSession(sessionId);
  if (!rec) throw new Error("Unknown session");
  if (ctx.closingSessions.has(sessionId)) throw Object.assign(new Error("Session is being removed"), { status: 409 });
  const rt = ctx.runtimeFor(rec);
  if (rt.connecting) await rt.connecting;
  if (rt.conn && !rt.conn.exited) {
    ctx.scheduleIdle(rt);
    return { ok: true, configOptions: rt.configOptions };
  }
  await ctx.spawnRuntime(rt, Boolean(rt.fxSessionId));
  ctx.scheduleIdle(rt);
  return { ok: true, configOptions: rt.configOptions };
}
