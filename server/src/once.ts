// A request that is asked again because its answer got lost is not done again: it gets the answer of the first one.
import type http from "node:http";
import { sendJson } from "./http-io.ts";

type Answer = { status: number; body: unknown };
const KEEP_MS = 5 * 60_000;
const CUT_SHORT: Answer = { status: 503, body: { error: "The request was cut short. Try again." } };

/** Returns whether a request was asked before, by the name the screen gave it; if so it is answered from here. */
export function createOnce(): (req: http.IncomingMessage, res: http.ServerResponse) => boolean {
  const asked = new Map<string, Promise<Answer>>();
  return (req, res) => {
    const id = req.headers["x-request-id"];
    if (req.method !== "POST" || typeof id !== "string") return false;
    const first = asked.get(id);
    if (first) {
      req.resume();
      void first.then(({ status, body }) => sendJson(res, status, body));
      return true;
    }
    let resolve!: (answer: Answer) => void;
    asked.set(id, new Promise((done) => (resolve = done)));
    const end = res.end.bind(res) as (text?: string) => http.ServerResponse;
    res.end = ((text?: string) => {
      // Half a request was not done, so asked again it is a new one.
      if (!req.complete) asked.delete(id);
      resolve(req.complete ? { status: res.statusCode, body: JSON.parse(text || "null") } : CUT_SHORT);
      setTimeout(() => asked.delete(id), KEEP_MS).unref();
      return end(text);
    }) as typeof res.end;
    return false;
  };
}
