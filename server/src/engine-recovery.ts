import fs from "node:fs";
import { AcpConn } from "./acp.ts";
import { APP_VERSION } from "./version.ts";
import { failOpenTool, openToolsFromEvents } from "./tool-recovery.ts";
import type { Store } from "./store.ts";
import type { FleetEvent, SessionRec } from "./types.ts";

export type EngineEmit = (sessionId: string | undefined, type: string, data: Record<string, unknown>) => FleetEvent;

/** A daemon restart loses in-memory turn and permission waiters; close them cleanly in the event log. */
export function recoverInterrupted(store: Store, emit: EngineEmit): void {
  for (const session of store.listSessions()) {
    const events = store.readEvents(session.id, 0);
    if (!events.length) {
      if (session.status === "running" || session.status === "attention") {
        store.updateSession(session.id, { status: "idle", updatedAt: Date.now() });
      }
      continue;
    }
    let activeTurn: string | null = null;
    const openPermissions = new Set<string>();
    for (const ev of events) {
      if (ev.type === "turn.started") activeTurn = String(ev.data?.turnId || "turn");
      else if (ev.type === "turn.ended") activeTurn = null;
      else if (ev.type === "permission.request") openPermissions.add(String(ev.data?.requestId || ""));
      else if (ev.type === "permission.resolved") openPermissions.delete(String(ev.data?.requestId || ""));
    }
    const openTools = openToolsFromEvents(events);
    if (!activeTurn && !openPermissions.size && !openTools.length && session.status !== "running" && session.status !== "attention") continue;
    for (const requestId of openPermissions) {
      if (!requestId) continue;
      emit(session.id, "permission.resolved", { requestId, optionId: null, cancelled: true, recovered: true });
    }
    for (const tool of openTools) {
      emit(session.id, "tool.update", { tool: failOpenTool(tool, "Fleet restarted before this step finished.") });
    }
    if (activeTurn) {
      emit(session.id, "turn.ended", { turnId: activeTurn, stopReason: "connection_lost", usage: null, recovered: true });
    }
    // Failing a stale abandoned tool card does not make an idle session fresh: keep its
    // updatedAt so a daemon restart does not reorder the sidebar.
    const turnOrStatusChanged = !!activeTurn || openPermissions.size > 0 || session.status === "running" || session.status === "attention";
    if (turnOrStatusChanged) {
      const updated = store.updateSession(session.id, {
        status: "idle",
        updatedAt: Date.now(),
        ...(activeTurn ? { lastStopReason: "connection_lost" } : {}),
      });
      if (updated) emit(session.id, "session.updated", { session: updated });
    }
  }
}

export async function closeOfflineSession(fxPath: string, store: Store, rec: SessionRec): Promise<void> {
  if (!rec.fxSessionId || (rec.turns || 0) === 0) return;
  const project = store.getProject(rec.projectId);
  if (!project) return;
  try {
    if (!fs.statSync(project.path).isDirectory()) return;
  } catch {
    return;
  }
  const conn = new AcpConn({
    command: fxPath,
    args: ["acp", "--permission-mode", rec.mode || "ask"],
    cwd: project.path,
  });
  try {
    await conn.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: {
          fs: { readTextFile: true, writeTextFile: true },
        },
        clientInfo: { name: "fleet-ide", title: "Fleet IDE", version: APP_VERSION },
      },
      5_000,
    );
    await Promise.race([
      conn.request("session/close", { sessionId: rec.fxSessionId }, 3_000),
      new Promise((resolve) => setTimeout(resolve, 1_200)),
    ]);
  } catch {
    // the fx session may already be gone
  } finally {
    try {
      conn.close();
    } catch {
      // ignore
    }
  }
}
