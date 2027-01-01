import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import type { Store } from "../store.ts";
import type { Runs } from "../run/runs.ts";
import { readPicture } from "../run/pictures.ts";
import { decodeParam, readJson, sendJson, type Sendable } from "../http-io.ts";
import { ensurePrivateDir, uid } from "../util.ts";
import { pagingMeta, parseSessionPageQuery, sendSessionEventsPage } from "../session-paging-http.ts";
import { framable } from "../local-page.ts";

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

export function createSessionRoutes({ runs, store, previewFor }: { runs: Runs; store: Store; previewFor: (projectId: string) => string }) {
  async function get(res: http.ServerResponse, url: URL, id: string, action: string | undefined, rest?: string): Promise<boolean> {
    const turn = url.searchParams.get("turn") || "all";
    if (action === undefined) {
      const q = parseSessionPageQuery(url, "eventsLimit");
      if (!q.ok) sendJson(res, 400, { error: q.error });
      else {
        const page = runs.events.eventsPage(id, { before: q.before, limit: q.limit });
        const session = store.getSession(id)!;
        sendJson(res, 200, { session, preview: previewFor(session.projectId), events: page.events, metaEvents: page.metaEvents, paging: pagingMeta(page) });
      }
    } else if (action === "events" && !rest) sendSessionEventsPage(res, url, id, runs.events);
    else if (action === "changes" && !rest) sendJson(res, 200, await runs.changes(id, turn));
    else if (action === "diff" && !rest) sendJson(res, 200, await runs.diff(id, turn, url.searchParams.get("path") || ""));
    else if (action === "helpers" && rest) sendJson(res, 200, runs.helperSteps(id, rest));
    else if (action === "pictures" && rest) {
      const picture = readPicture(store.dir, id, rest);
      if (!picture) res.writeHead(404).end();
      else {
        res.writeHead(200, { "content-type": picture.type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
        res.end(picture.bytes);
      }
    }
    else return false;
    return true;
  }

  async function post(req: http.IncomingMessage, res: http.ServerResponse, id: string, action: string): Promise<boolean> {
    const body = await readJson(req, 24 * 1024 * 1024);
    const bad = (error: string) => {
      sendJson(res, 400, { error });
      return true;
    };
    const ok = <T>(value: Sendable<T>) => {
      sendJson(res, 200, value);
      return true;
    };
    switch (action) {
      case "prompt": {
        const message = typeof body.text === "string" ? body.text : "";
        if (!message.trim() && !(Array.isArray(body.images) && body.images.length)) return bad("Missing text");
        try {
          return ok(await runs.prompt(id, message, body.images));
        } catch (err: any) {
          if (/image/i.test(String(err?.message)) && !err.status) return bad(err.message);
          throw err;
        }
      }
      case "steer":
        if (typeof body.text !== "string") return bad("Missing text");
        try {
          return ok(await runs.steer(id, body.text, body.images));
        } catch (err: any) {
          if (/image/i.test(String(err?.message)) && !err.status) return bad(err.message);
          throw err;
        }
      case "cancel":
        return ok(runs.cancel(id));
      case "takeback":
        if (typeof body.id !== "string") return bad("Missing id");
        return ok(runs.takeBack(id, body.id));
      case "answer":
        if (typeof body.id !== "string" || typeof body.choice !== "string") return bad("Missing id or choice");
        return ok(runs.answer(id, body.id, body.choice, text(body.text)));
      case "config":
        if (typeof body.configId !== "string" || body.value === undefined) return bad("Missing configId or value");
        return ok({ configOptions: await runs.setConfig(id, body.configId, String(body.value)) });
      case "model": {
        const connection = text(body.connection);
        const model = text(body.model);
        if (!connection || !model) return bad("Missing connection or model");
        return ok(await runs.setModel(id, { connection, model, ...(text(body.effort) ? { effort: text(body.effort) } : {}) }));
      }
      case "compact":
        return ok(await runs.compact(id));
      case "check":
        return ok(await runs.check(id, text(body.command)));
      case "undo":
        if (!text(body.turnId)) return bad("Missing turnId");
        return ok(await runs.undo(id, text(body.turnId)!, typeof body.path === "string" && body.path ? body.path : undefined));
      case "open-port": {
        const opened = await runs.openPort(id, Number(body.port));
        // Asked with the address, it also says whether that page can stand inside the app.
        if (!opened.port || typeof body.url !== "string") return ok(opened);
        return ok({ ...opened, framed: await framable(body.url, opened.port, "http://" + req.headers.host) });
      }
      case "rename":
        return typeof body.title === "string" ? ok(await runs.rename(id, body.title)) : bad("Missing title");
      case "seen":
        return ok(runs.seen(id));
      case "warm":
        return ok(runs.warm(id));
      // He asked for a new run and this empty one is it: it counts as made now.
      case "again": {
        if (!store.getSession(id)!.turns) runs.events.emit(id, "session.updated", { session: store.updateSession(id, { updatedAt: Date.now() })! });
        return ok({ ok: true });
      }
      case "attach":
        return ok(await runs.attach(id));
      case "remove": {
        const removed = await runs.remove(id);
        sendJson(res, removed ? 200 : 404, { ok: removed });
        return true;
      }
      default:
        return false;
    }
  }

  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, url: URL, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "sessions") return false;
    if (parts.length === 2) {
      if (method !== "POST") return false;
      const body = await readJson(req);
      if (typeof body.projectId === "string" && body.projectId) sendJson(res, 201, await runs.create(body.projectId));
      else if (body.projectId !== undefined && body.projectId !== null && body.projectId !== "") sendJson(res, 400, { error: "Missing projectId" });
      else if (runs.chats?.takesNew) sendJson(res, 201, await runs.create(runs.chats.folders.home().id));
      else {
        // No folder is open and none fits: a run of its own, in an empty folder in Stolos's data folder.
        const folder = path.join(store.dir, "no-project", uid("nop"));
        ensurePrivateDir(folder);
        const project = store.addNoProject(folder);
        let out: Awaited<ReturnType<typeof runs.create>>;
        try {
          out = await runs.create(project.id);
        } catch (err) {
          store.removeProject(project.id);
          fs.rmSync(folder, { recursive: true, force: true });
          throw err;
        }
        const session = store.updateSession(out.session.id, { noProject: true })!;
        runs.events.emit(session.id, "session.updated", { session });
        sendJson(res, 201, { ...out, session });
      }
      return true;
    }
    const id = decodeParam(parts[2]);
    const rest = parts[4] === undefined ? undefined : decodeParam(parts[4]);
    if (id === null || rest === null) sendJson(res, 400, { error: "Bad session id" });
    else if (!store.getSession(id) || store.getSession(id)!.hidden) sendJson(res, 404, { error: "Unknown session" });
    else if (parts.length > 5) return false;
    else if (method === "GET") return get(res, url, id, parts[3], rest);
    else if (method === "POST" && parts.length === 4) return post(req, res, id, parts[3]);
    else return false;
    return true;
  };
}
