// What was learned from corrections & online RSI: list, forget, generalize, 1-click revert, and event trigger.
import type http from "node:http";
import type { Practice } from "../practice/practice.ts";
import { decodeParam, readJson, sendJson } from "../http-io.ts";

const TRIGGER_MESSAGES: Record<string, string> = {
  already_running: "A learning pass is already running.",
  practice_off: "Turn learning on first.",
  working: "Waiting for the current run to finish.",
  box_unavailable: "Practice cannot run on this computer.",
  closed: "Learning is stopped.",
};

export function createLearnedRoutes({ practice }: { practice: Practice }) {
  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "learned") return false;

    if (parts.length === 2 && method === "GET") {
      sendJson(res, 200, practice.state());
      return true;
    }

    if (parts.length === 3 && parts[2] === "trigger" && method === "POST") {
      const body = (await readJson(req).catch(() => ({}))) as Record<string, unknown>;
      const sessionId = typeof body.sessionId === "string" ? body.sessionId : undefined;
      const reason = typeof body.reason === "string" ? body.reason : "manual";
      const force = body.force === true;
      const result = await practice.trigger({ sessionId, reason, force });
      const message = result.started ? "Learning pass started." : (TRIGGER_MESSAGES[result.reason] ?? "Checked for new corrections.");
      sendJson(res, 200, { ok: true, message, ...result });
      return true;
    }

    if (parts.length === 4 && method === "POST") {
      const action = parts[3];
      if (action !== "forget" && action !== "everywhere" && action !== "revert") return false;
      const body = (await readJson(req).catch(() => ({}))) as Record<string, unknown>;
      const id = decodeParam(parts[2]);
      let ok = false;
      if (id !== null) {
        if (action === "forget") ok = practice.forget(id);
        else if (action === "everywhere") ok = practice.everywhere(id);
        else {
          const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim() : "Reverted by user.";
          ok = practice.revert(id, reason);
        }
      }
      sendJson(res, ok ? 200 : 404, { ok });
      return true;
    }

    return false;
  };
}
