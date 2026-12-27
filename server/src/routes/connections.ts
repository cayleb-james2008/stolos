import type http from "node:http";
import { installedAdapters } from "../acp/adapters.ts";
import type { Runs } from "../run/runs.ts";
import { decodeParam, readJson, sendJson } from "../http-io.ts";
import { createToolRoutes } from "./tools.ts";

/** Model services and local ACP engines. A key passes through here once and is never logged or sent back. */
export function createConnectionRoutes({ runs }: { runs: Runs }) {
  const toolRoutes = createToolRoutes({ runs });
  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, parts: string[]): Promise<boolean> => {
    if (await toolRoutes(req, res, method, parts)) return true;
    if (parts[0] !== "api" || parts[1] !== "connections" || parts.length > 4) return false;
    const connections = runs.connections;
    if (parts.length === 2 && method === "GET") {
      sendJson(res, 200, { connections: connections ? await connections.list() : [] });
      return true;
    }
    if (parts.length === 3 && parts[2] === "engines" && method === "GET") {
      sendJson(res, 200, { engines: installedAdapters() });
      return true;
    }
    if (parts.length < 3 || method !== "POST") return false;
    const id = decodeParam(parts[2]);
    // A broken body must not come back in an error message: it may hold the key.
    const body = await readJson(req).catch(() => null);
    if (!id || !body) sendJson(res, 400, { error: "Bad request" });
    else if (!connections) sendJson(res, 404, { error: "Model connections are not available" });
    else {
      try {
        if (parts.length === 4 && parts[3] === "forget") {
          await connections.forget(id);
          sendJson(res, 200, { ok: true });
        } else if (parts.length === 3 && typeof body.key === "string") sendJson(res, 200, await connections.saveKey(id, body.key));
        else sendJson(res, 400, { error: "Missing key" });
      } catch (err) {
        const known = (err as Error).message === "Unknown connection.";
        sendJson(res, known ? 404 : 500, { error: known ? "Unknown connection." : "The connection could not be changed." });
      }
    }
    return true;
  };
}
