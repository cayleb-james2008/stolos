import type http from "node:http";
import type { Runs } from "../run/runs.ts";
import type { ToolUse } from "../types.ts";
import { decodeParam, readJson, sendJson } from "../http-io.ts";

const USES: ToolUse[] = ["ask", "always", "off"];

/** His tool servers for the settings: what each offers, Code-Mode token savings, and ask/always/off controls. */
export function createToolRoutes({ runs }: { runs: Runs }) {
  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "tools") return false;
    const { servers } = runs;
    if (parts.length === 2 && method === "GET") {
      const tools = await servers.list(true);
      sendJson(res, 200, { tools, codeMode: servers.tokenStats() });
      return true;
    }
    const name = parts.length === 3 ? decodeParam(parts[2]) : null;
    if (name === null || method !== "POST") return false;
    const body = await readJson(req);
    if (!USES.includes(body.use)) {
      sendJson(res, 400, { error: "use must be ask, always or off" });
    } else if (!servers.setUse(name, body.use)) {
      sendJson(res, 404, { error: "Unknown tool server" });
    } else sendJson(res, 200, { ok: true, use: body.use });
    return true;
  };
}
