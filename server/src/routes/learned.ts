import type http from "node:http";
import type { Practice } from "../practice/practice.ts";
import { decodeParam, readJson, sendJson } from "../http-io.ts";

/** What was learned from his corrections: list, forget, and make a rule hold in every project. */
export function createLearnedRoutes({ practice }: { practice: Practice }) {
  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "learned") return false;
    if (parts.length === 2 && method === "GET") sendJson(res, 200, practice.state());
    else if (parts.length === 4 && (parts[3] === "forget" || parts[3] === "everywhere") && method === "POST") {
      await readJson(req);
      const id = decodeParam(parts[2]);
      const ok = id !== null && (parts[3] === "forget" ? practice.forget(id) : practice.everywhere(id));
      sendJson(res, ok ? 200 : 404, { ok });
    } else return false;
    return true;
  };
}
