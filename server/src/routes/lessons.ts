import type http from "node:http";
import type { Store } from "../store.ts";
import { decodeParam, readJson, sendJson } from "../http-io.ts";
import { acceptLesson, getLesson, listLessons, rejectLesson } from "../lessons.ts";

export function createLessonRoutes({ store }: { store: Store }) {
  return async (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    method: string,
    url: URL,
    parts: string[],
  ): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "lessons") return false;
    if (parts.length === 2 && method === "GET") {
      const status = url.searchParams.get("status") || "proposed";
      return sendJson(res, 200, { lessons: listLessons(store, { status }) }), true;
    }
    if (parts.length === 3 && method === "GET") {
      const id = decodeParam(parts[2]);
      if (id === null) return sendJson(res, 400, { error: "Bad lesson id" }), true;
      return sendJson(res, 200, { lesson: getLesson(store, id) }), true;
    }
    if (parts.length === 4 && method === "POST" && (parts[3] === "accept" || parts[3] === "reject")) {
      const id = decodeParam(parts[2]);
      if (id === null) return sendJson(res, 400, { error: "Bad lesson id" }), true;
      const body = await readJson(req);
      if (parts[3] === "accept") {
        return sendJson(res, 200, { lesson: acceptLesson(store, id) }), true;
      }
      const reason = typeof body.reason === "string" ? body.reason : "";
      return sendJson(res, 200, { lesson: rejectLesson(store, id, reason) }), true;
    }
    return false;
  };
}
