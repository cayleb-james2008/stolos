import { addLesson } from "./fleet.ts";
import { recordManualRetro } from "./lessons-retro.ts";
import { cancelPendingSteers } from "./engine-runtime.ts";
import { settlePermission } from "./engine-permissions.ts";
import { normalizePromptImages } from "./tools.ts";
import { isPermissionMode } from "./permission-mode.ts";
import { continuationPrompt, newAutonomyState, repairPrompt } from "./autonomy.ts";
import { preloadPromptFiles } from "./preload.ts";
import { oneLine, uid } from "./util.ts";
import type { ConfigOption, PromptImage, SessionRec } from "./types.ts";
import type { AutonomyTurnMeta, OperationsCtx, Runtime, TurnRuntime } from "./engine-types.ts";

async function startTurn(
  ctx: OperationsCtx,
  sessionId: string,
  message: string,
  images: PromptImage[],
  opts: { autonomy?: AutonomyTurnMeta; fxPrompt?: string; emitUserMessage?: boolean } = {},
): Promise<{ turnId: string }> {
  const rt = await ctx.ensureRuntime(sessionId);
  const rec = ctx.store.getSession(sessionId);
  if (!rec) throw new Error("Unknown session");
  if (!rt.fxSessionId) throw new Error("Session has no fx session");
  if (!rt.conn || rt.conn.exited) throw new Error("Session is not connected");
  if (rt.turn && !rt.turn.done) throw new Error("A turn is already running. Steer or cancel it.");
  if (rt.promptInFlight) throw Object.assign(new Error("Another prompt is in flight (compact or rename); wait for it to finish"), { status: 409 });

  const startedAt = ctx.tick();
  const autonomy = opts.autonomy ? { ...opts.autonomy } : undefined;
  const turn: TurnRuntime = {
    id: uid("turn"),
    startedAt,
    userRequest: message,
    edits: [],
    checks: [],
    readOnly: [],
    done: false,
    sessionId,
    contractBuffers: new Map(),
    ...(autonomy ? { autonomy: autonomy as TurnRuntime["autonomy"] } : {}),
  };
  rt.turn = turn;
  if (!autonomy) rt.autonomy = newAutonomyState();
  ctx.clearIdle(rt);
  ctx.clearCancel(rt);
  rt.approvedWritePaths.clear();
  rt.snapshotKeys.clear();
  const patch: Partial<SessionRec> = {
    status: "running",
    updatedAt: Date.now(),
    turns: (rec.turns || 0) + 1,
  };
  if (!autonomy && !rec.titleLocked && (!rec.title || rec.title === "Untitled run")) patch.title = oneLine(message || "Image prompt", 60);
  const updated = ctx.store.updateSession(sessionId, patch)!;
  ctx.emit(sessionId, "session.updated", { session: updated });
  if (autonomy?.kind === "continuation") {
    ctx.emit(sessionId, "continuation", {
      turnId: turn.id,
      fromTurnId: autonomy.fromTurnId,
      index: autonomy.index,
      max: autonomy.max,
      label: autonomy.label,
    });
  } else if (autonomy?.kind === "repair") {
    ctx.emit(sessionId, "repair", {
      turnId: turn.id,
      fromTurnId: autonomy.fromTurnId,
      attempt: autonomy.attempt,
      max: autonomy.max,
      failure: autonomy.failure,
      previousAttempts: autonomy.previous || [],
    });
  }
  if (opts.emitUserMessage !== false) {
    ctx.emit(sessionId, "user.message", { text: message, turnId: turn.id, ...(images.length ? { images } : {}) });
  }
  ctx.emit(sessionId, "turn.started", {
    turnId: turn.id,
    at: startedAt,
    ...(autonomy ? { step: autonomy.kind, ...(autonomy.kind === "continuation" ? { label: autonomy.label } : { attempt: autonomy.attempt, max: autonomy.max }) } : {}),
  });

  const promptText = opts.fxPrompt ?? message;
  const blocks: Array<Record<string, unknown>> = [];
  if (promptText) blocks.push({ type: "text", text: promptText });
  const project = ctx.store.getProject(rec.projectId);
  const preloaded = project ? preloadPromptFiles(project.path, promptText) : null;
  if (preloaded) blocks.push({ type: "text", text: preloaded });
  if (opts.emitUserMessage !== false) {
    for (const img of images) blocks.push({ type: "image", data: img.data, mimeType: img.mimeType });
  }
  const payload = { sessionId: rt.fxSessionId, prompt: blocks };
  rt.promptInFlight = true;
  rt.conn!
    .request("session/prompt", payload)
    .then((res) => {
      rt.promptInFlight = false;
      ctx.finishTurn(rt, turn, res, null);
    })
    .catch((err) => {
      rt.promptInFlight = false;
      ctx.finishTurn(rt, turn, null, err as Error);
    });
  return { turnId: turn.id };
}

export async function prompt(
  ctx: OperationsCtx,
  sessionId: string,
  text: string,
  rawImages: unknown = [],
): Promise<{ turnId: string }> {
  const message = String(text ?? "").trim();
  const images = normalizePromptImages(rawImages);
  if (!message && images.length === 0) throw new Error("Empty prompt");
  if (message.length > 256 * 1024) throw Object.assign(new Error("Prompt text too large (max 256 KB)"), { status: 400 });
  return startTurn(ctx, sessionId, message, images as PromptImage[], { emitUserMessage: true });
}

export async function startAutonomyTurn(
  ctx: OperationsCtx,
  sessionId: string,
  text: string,
  meta: AutonomyTurnMeta,
): Promise<{ turnId: string } | null> {
  const rt = ctx.getRuntime(sessionId);
  if (!rt || ctx.isDisposed()) return null;
  if (!rt.autonomy || rt.autonomy.stopped) return null;
  if (!rt.conn || rt.conn.exited || rt.closing) return null;
  if (rt.turn && !rt.turn.done) return null;
  if (rt.promptInFlight) return null;
  if (!ctx.store.getSession(sessionId)) return null;
  const fxPrompt = meta.kind === "continuation" ? continuationPrompt(meta.label) : repairPrompt(meta.attempt, meta.failure, meta.previous || []);
  try {
    return await startTurn(ctx, sessionId, text, [], { autonomy: meta, fxPrompt, emitUserMessage: false });
  } catch {
    return null;
  }
}

export async function steer(ctx: OperationsCtx, sessionId: string, text: string): Promise<{ ok: boolean }> {
  const message = text.trim();
  if (!message) throw new Error("Empty steer");
  if (message.length > 64 * 1024) throw new Error("Steer message too large");
  const rt = ctx.getRuntime(sessionId);
  if (!rt || !rt.conn || !rt.turn || rt.turn.done) throw new Error("No running turn to steer");
  if (!rt.capabilities?._meta?.fx?.steering) throw new Error("This engine does not support steering");
  const conn = rt.conn;
  const controller = new AbortController();
  rt.steers.add(controller);
  void conn
    .request(
      "session/prompt",
      {
        sessionId: rt.fxSessionId,
        prompt: [{ type: "text", text: message }],
        _meta: { fx: { steer: true } },
      },
      ctx.steerTimeoutMs,
      controller.signal,
    )
    .then((res) => {
      if (controller.signal.aborted) return;
      const delivered = res?._meta?.fx?.steering;
      if (delivered === "dropped") ctx.emit(sessionId, "notice", { text: "Steer was dropped (turn ended).", tone: "warn" });
    })
    .catch((err) => {
      if (controller.signal.aborted) return;
      const detail = String((err as Error).message || err);
      const text = /timed out after/.test(detail)
        ? "Steer timed out after " + ctx.steerTimeoutMs + "ms — send it as a new prompt."
        : "Steer failed: " + detail + " — send it as a new prompt.";
      ctx.emit(sessionId, "notice", { text, tone: "warn" });
    })
    .finally(() => {
      rt.steers.delete(controller);
    });
  ctx.emit(sessionId, "turn.steered", { text: message });
  return { ok: true };
}

export function cancel(ctx: OperationsCtx, sessionId: string): { ok: boolean } {
  const rt = ctx.getRuntime(sessionId);
  if (!rt || !rt.conn || rt.conn.exited) return { ok: true };
  if (rt.autonomy) rt.autonomy.stopped = true;
  cancelPendingSteers(rt);
  const conn = rt.conn;
  for (const requestId of [...rt.permissions.keys()]) {
    settlePermission(ctx, rt, requestId, {
      conn,
      cancelled: true,
      optionId: null,
      fsFailedText: "Write cancelled",
      onLive: (liveConn, w) => {
        if (w.fsWrite) liveConn.respondError(w.rpcId, -32003, "Write cancelled");
        else liveConn.respond(w.rpcId, { outcome: { outcome: "cancelled" } });
      },
    });
  }
  conn.notify("session/cancel", { sessionId: rt.fxSessionId });
  ctx.emit(sessionId, "turn.cancel.requested", {});
  ctx.armCancelGrace(rt);
  return { ok: true };
}

export async function setConfig(
  ctx: OperationsCtx,
  sessionId: string,
  configId: string,
  value: string,
): Promise<ConfigOption[]> {
  if (configId === "mode" && !isPermissionMode(value)) {
    throw Object.assign(new Error("Unknown permission mode"), { status: 400 });
  }
  const rt = await ctx.ensureRuntime(sessionId);
  if (!rt.conn) throw new Error("Session is not connected");
  // The permission mode belongs to Stolos only. Never send it to fx: fx stays in
  // ask mode so Stolos sees every step and applies the run mode itself.
  if (configId === "mode") {
    ctx.store.updateSession(sessionId, { mode: String(value) });
    const opt = rt.configOptions.find((o) => o.id === "mode");
    if (opt) opt.currentValue = String(value);
    ctx.applyConfig(rt, { configOptions: rt.configOptions }, true);
    return rt.configOptions;
  }
  rt.busy += 1;
  ctx.clearIdle(rt);
  try {
    const res = await rt.conn.request(
      "session/set_config_option",
      {
        sessionId: rt.fxSessionId,
        configId,
        value: String(value),
      },
      15_000,
    );
    if (ctx.isDisposed()) throw new Error("Engine is shutting down");
    const opt = rt.configOptions.find((o) => o.id === configId);
    if (opt) opt.currentValue = String(value);
    if (res && Array.isArray(res.configOptions)) rt.configOptions = res.configOptions;
    ctx.applyConfig(rt, { configOptions: rt.configOptions }, true);
    return rt.configOptions;
  } finally {
    rt.busy = Math.max(0, rt.busy - 1);
    ctx.scheduleIdle(rt);
  }
}

export async function compact(ctx: OperationsCtx, sessionId: string): Promise<{ ok: boolean; usage?: unknown }> {
  const rt = await ctx.ensureRuntime(sessionId);
  if (!rt.conn) throw new Error("Session is not connected");
  if (rt.turn && !rt.turn.done) throw new Error("Cannot compact while a turn is running");
  if (rt.promptInFlight) throw Object.assign(new Error("Another prompt is in flight; wait for it to finish"), { status: 409 });
  rt.promptInFlight = true;
  rt.busy += 1;
  ctx.clearIdle(rt);
  try {
    const res = await rt.conn.request(
      "session/prompt",
      {
        sessionId: rt.fxSessionId,
        prompt: [{ type: "text", text: "/compact" }],
      },
      120_000,
    );
    if (ctx.isDisposed()) throw new Error("Engine is shutting down");
    ctx.emit(sessionId, "notice", { text: "Context compacted.", tone: "info" });
    return { ok: true, usage: res?.usage ?? null };
  } finally {
    rt.promptInFlight = false;
    rt.busy = Math.max(0, rt.busy - 1);
    ctx.scheduleIdle(rt);
  }
}

export async function rename(
  ctx: OperationsCtx,
  sessionId: string,
  title: string,
): Promise<{ ok: boolean; title: string }> {
  if (ctx.isDisposed()) throw new Error("Engine is shutting down");
  const clean = title.replace(/[\r\n]+/g, " ").trim().slice(0, 200);
  if (!clean) throw new Error("Empty title");
  const rec = ctx.store.updateSession(sessionId, { title: clean, updatedAt: Date.now(), titleLocked: true });
  if (!rec) throw new Error("Unknown session");
  ctx.emit(sessionId, "session.info", { title: clean, updatedAt: rec.updatedAt });
  ctx.emit(sessionId, "session.updated", { session: rec });
  const rt = ctx.getRuntime(sessionId);
  if (rt?.conn && !rt.conn.exited && !rt.turn && !rt.connecting && !rt.promptInFlight) {
    rt.promptInFlight = true;
    rt.busy += 1;
    ctx.clearIdle(rt);
    try {
      await rt.conn.request("session/prompt", { sessionId: rt.fxSessionId, prompt: [{ type: "text", text: "/rename " + clean }] }, 15_000);
    } catch {
      // local title stands even if the engine couldn't rename its stored session
    } finally {
      rt.promptInFlight = false;
      rt.busy = Math.max(0, rt.busy - 1);
      ctx.scheduleIdle(rt);
    }
  }
  return { ok: true, title: clean };
}

export async function recordLesson(note: string): Promise<{ ok: boolean; output: string }> {
  const text = note.trim();
  if (!text) return { ok: false, output: "empty lesson" };
  return addLesson(text);
}

export async function retro(
  ctx: OperationsCtx,
  sessionId: string,
  note: string,
): Promise<{ ok: boolean; output: string }> {
  const rec = ctx.store.getSession(sessionId);
  if (!rec) throw new Error("Unknown session");
  const res = recordManualRetro(ctx.store, sessionId, note);
  ctx.emit(sessionId, "notice", {
    text: res.ok ? "Lesson proposed for review in the lesson inbox." : "Lesson not recorded: " + res.output,
    tone: res.ok ? "info" : "warn",
  });
  return res;
}
