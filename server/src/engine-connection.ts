import fs from "node:fs";
import path from "node:path";
import { AcpConn } from "./acp.ts";
import { APP_VERSION } from "./version.ts";
import { appendPrivateFileSync, ensurePrivateDir, writePrivateFileSync } from "./util.ts";
import type { ConnectionCtx, Runtime } from "./engine-types.ts";

export function spawnRuntime(ctx: ConnectionCtx, rt: Runtime, resume: boolean): Promise<void> {
  if (ctx.isDisposed()) return Promise.reject(new Error("Engine is shutting down"));
  if (ctx.closingSessions.has(rt.sessionId)) {
    return Promise.reject(Object.assign(new Error("Session is being removed"), { status: 409 }));
  }
  if (rt.connecting) return rt.connecting;
  if (rt.conn && !rt.conn.exited) return Promise.resolve();
  const p = connectRuntime(ctx, rt, resume).finally(() => {
    if (rt.connecting === p) rt.connecting = null;
  });
  rt.connecting = p;
  return p;
}

async function connectRuntime(ctx: ConnectionCtx, rt: Runtime, resume: boolean): Promise<void> {
  const rec = ctx.store.getSession(rt.sessionId);
  if (!rec) throw new Error("Unknown session " + rt.sessionId);
  const project = ctx.store.getProject(rec.projectId);
  if (!project) throw new Error("Unknown project for session " + rt.sessionId);
  try {
    if (!fs.statSync(project.path).isDirectory()) throw new Error("not a directory");
  } catch {
    throw new Error("Workspace folder no longer exists: " + project.path);
  }
  if (rt.conn && !rt.conn.exited) return;

  // Build the prompt before spawning fx or writing logs so an unsafe or unreadable
  // configured vault path fails visibly at the point of use with no child left behind.
  const sysPrompt = ctx.systemPromptFor(project, rec.id);

  const logsDir = path.join(ctx.store.dir, "logs");
  ensurePrivateDir(logsDir);
  const logFile = path.join(logsDir, "fx-" + rec.id + ".log");
  // Create/tighten the engine log as 0600 before fx can open it with a default umask.
  writePrivateFileSync(logFile, "", "a");
  // fx always asks Stolos first; Stolos applies the run's permission mode and records every step.
  const args = ["acp", "--permission-mode", "ask", "--log-file", logFile];
  const conn = new AcpConn({ command: ctx.fxPath, args, cwd: project.path });
  rt.conn = conn;
  rt.detaching = false;
  conn.onLog = (line) => {
    try {
      appendPrivateFileSync(logFile, line);
    } catch {
      // ignore
    }
  };
  conn.onNotification = (method, params) => {
    if (rt.detaching || rt.conn !== conn) return;
    ctx.onNotification(rt, method, params);
  };
  conn.onRequest = (method, params, id) => {
    if (rt.detaching || rt.conn !== conn) {
      try {
        if (method === "session/request_permission") conn.respond(id, { outcome: { outcome: "cancelled" } });
        else conn.respondError(id, -32003, "Session connection is closing");
      } catch {
        // ignore
      }
      return;
    }
    ctx.onRequest(rt, method, params, id);
  };
  conn.onExit = (code, signal) => ctx.onConnExit(rt, conn, code, signal);

  try {
    const init = await conn.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: {
          fs: { readTextFile: true, writeTextFile: true },
        },
        clientInfo: { name: "fleet-ide", title: "Fleet IDE", version: APP_VERSION },
      },
      30_000,
    );
    if (ctx.isDisposed()) throw new Error("Engine is shutting down");
    rt.capabilities = init?.agentCapabilities || {};
    if (Array.isArray(init?.authMethods)) rt.capabilities.authMethods = init.authMethods;
    let resumeLost = false;
    if (resume && rt.fxSessionId) {
      const sessionToResume = rt.fxSessionId;
      try {
        const res = await conn.request(
          "session/resume",
          {
            sessionId: sessionToResume,
            cwd: project.path,
            mcpServers: [],
            systemPrompt: sysPrompt,
          },
          30_000,
        );
        if (ctx.isDisposed()) throw new Error("Engine is shutting down");
        ctx.applyConfig(rt, res, true);
      } catch (err) {
        const message = String((err as Error)?.message || err);
        if (!/session.*not\s*found|unknown session/i.test(message)) throw err;
        resumeLost = true;
        rt.fxSessionId = null;
      }
    }
    if (!rt.fxSessionId) {
      const res = await conn.request(
        "session/new",
        {
          cwd: project.path,
          mcpServers: [],
          systemPrompt: sysPrompt,
        },
        30_000,
      );
      if (ctx.isDisposed()) throw new Error("Engine is shutting down");
      if (!res?.sessionId) throw new Error("fx did not return a session id");
      rt.fxSessionId = res.sessionId;
      ctx.store.updateSession(rec.id, { fxSessionId: res.sessionId });
      ctx.applyConfig(rt, res, resumeLost);
      if (resumeLost && (ctx.store.getSession(rec.id)?.turns || 0) > 0) {
        ctx.emit(rec.id, "notice", {
          text: "The engine could not resume the previous context; started a fresh context for this run.",
          tone: "warn",
        });
      }
    }
  } catch (err) {
    try {
      conn.close();
    } catch {
      // ignore
    }
    if (rt.conn === conn) rt.conn = null;
    rt.detaching = false;
    throw err;
  }
  if (!ctx.isDisposed()) ctx.scheduleIdle(rt);
}
