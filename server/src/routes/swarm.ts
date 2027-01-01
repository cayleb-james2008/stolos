// Swarm board API routes:
//   GET  /api/sessions/:id/swarm
//   POST /api/sessions/:id/swarm/post
import type http from "node:http";
import type { Runs } from "../run/runs.ts";
import type { Store } from "../store.ts";
import { decodeParam, readJson, sendJson } from "../http-io.ts";
import { SwarmBoard, type BoardPost } from "../run/swarm-board.ts";

const VALID_KINDS = new Set(["claim", "update", "done", "review", "handoff", "wrapup"]);

export function createSwarmRoutes({ runs, store }: { runs: Runs; store: Store }) {
  const board = new SwarmBoard(store.dir);

  // Register swarm/wrap-up lifecycle hooks cleanly without clobbering sibling lanes.
  if (typeof runs.registerHooks === "function") {
    const prevWrapUp = runs.hooks.onWrapUp;
    runs.registerHooks({
      onWrapUp: async (ctx) => {
        const prior = await prevWrapUp(ctx);
        board.post(
          ctx.sessionId,
          { agent: "coordinator", role: "coordinator", kind: "wrapup", text: `Wrap-up requested: ${ctx.prompt.slice(0, 200)}` },
          { emit: (type, data) => runs.events.emit(ctx.sessionId, type, data) },
        );
        return prior || true;
      },
    });
  }

  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, url: URL, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "sessions" || !parts[2]) return false;
    const area = parts[3];
    if (area !== "swarm") return false;

    const id = decodeParam(parts[2]);
    if (!id) {
      sendJson(res, 400, { error: "Bad session id" });
      return true;
    }
    const session = store.getSession(id);
    if (!session || session.hidden) {
      sendJson(res, 404, { error: "Unknown session" });
      return true;
    }

    if (area === "swarm" && parts.length === 4 && method === "GET") {
      const since = Math.max(0, Number.parseInt(url.searchParams.get("since") || "0", 10) || 0);
      sendJson(res, 200, board.snapshot(id, since));
      return true;
    }

    if (area === "swarm" && parts.length === 5 && parts[4] === "post" && method === "POST") {
      const body = await readJson(req);
      const agent = typeof body.agent === "string" ? body.agent.trim() : "";
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!agent || !text) {
        sendJson(res, 400, { error: "Missing agent or text" });
        return true;
      }
      const kind = typeof body.kind === "string" && VALID_KINDS.has(body.kind) ? (body.kind as BoardPost["kind"]) : undefined;
      const post = board.post(
        id,
        {
          agent,
          text,
          role: typeof body.role === "string" ? body.role.trim() : undefined,
          model: typeof body.model === "string" ? body.model.trim() : undefined,
          kind,
        },
        {
          emit: (type, data) => runs.events.emit(id, type, data),
          hooks: runs.hooks,
        },
      );
      sendJson(res, 201, { post });
      return true;
    }

    return false;
  };
}
