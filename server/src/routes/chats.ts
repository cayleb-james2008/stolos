// The same addresses as for any run, answered by OpenCode for a chat that lives there.
import type http from "node:http";
import { decodeParam, readJson, sendJson } from "../http-io.ts";
import { clip, patchLines } from "../opencode/steps.ts";
import type { Runs } from "../run/runs.ts";
import { compactEvents, type Store } from "../store.ts";
import { normalizePromptImages } from "../tools.ts";

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

export function createChatRoutes({ runs, store, previewFor }: { runs: Runs; store: Store; previewFor: (projectId: string) => string }) {
  async function get(id: string, action: string | undefined, rest: string | undefined, url: URL): Promise<unknown> {
    const chats = runs.chats!;
    const turn = url.searchParams.get("turn") || "all";
    if (action === undefined) {
      const talk = await chats.show(id);
      talk.log = compactEvents(talk.log);
      const session = store.getSession(id)!;
      return { session, preview: previewFor(session.projectId), events: talk.log, metaEvents: [], paging: { hasEarlier: chats.open.hasEarlier(id), oldestSeq: talk.log[0]?.seq ?? null, limit: talk.log.length, totalEvents: talk.log.length } };
    }
    if (action === "events") {
      const before = Number(url.searchParams.get("before"));
      const talk = await chats.show(id);
      const known = talk.log.filter((e) => e.seq < before);
      const events = compactEvents(known.length ? known : await chats.open.earlier(id));
      return { events, metaEvents: [], paging: { hasEarlier: chats.open.hasEarlier(id), oldestSeq: events[0]?.seq ?? null, limit: events.length, totalEvents: talk.log.length } };
    }
    if (action === "helpers" && rest) return chats.open.crew.steps(id, rest);
    if (action === "changes") return { files: (await chats.open.files(id, turn)).map((f) => ({ path: f.file, status: f.status === "modified" ? "changed" : (f.status ?? "changed"), added: f.additions ?? 0, removed: f.deletions ?? 0, binary: false, size: 0 })) };
    if (action === "diff") {
      const wanted = url.searchParams.get("path") || "";
      const file = (await chats.open.files(id, turn)).find((f) => f.file === wanted);
      if (!file) throw Object.assign(new Error("No changes to show"), { status: 404 });
      return { path: file.file, additions: file.additions ?? 0, deletions: file.deletions ?? 0, ...patchLines(file.patch ?? ""), created: file.status === "added", changed: true };
    }
    return undefined;
  }

  async function post(id: string, action: string, body: Record<string, unknown>): Promise<unknown> {
    const chats = runs.chats!;
    const session = store.getSession(id)!;
    const bad = (message: string) => Object.assign(new Error(message), { status: 400 });
    switch (action) {
      case "prompt":
      case "steer": {
        const images = normalizePromptImages(body.images);
        if (typeof body.text !== "string" || (!body.text.trim() && !images.length)) throw bad("Missing text");
        return chats.say(id, body.text, images);
      }
      case "model": {
        const connection = text(body.connection), model = text(body.model), effort = text(body.effort);
        if (!connection || !model) throw bad("Missing connection or model");
        if (connection === "opencode") return chats.pick(id, { model, ...(effort ? { effort } : {}) });
        if (session.turns) throw bad("This chat lives in OpenCode, so it goes on with the models there. Start a new run for this one.");
        const project = store.getProject(session.projectId);
        if (project?.guest) {
          await runs.snapshots.fits(project.path);
          chats.folders.welcome(project);
        }
        const { inOpenCode: _, engine: __, mine: ___, ...plain } = session;
        store.putSession(plain);
        return runs.setModel(id, { connection, model, ...(effort ? { effort } : {}) });
      }
      case "answer":
        if (typeof body.id !== "string" || typeof body.choice !== "string") throw bad("Missing id or choice");
        return chats.answer(id, body.id, body.choice, text(body.text)?.slice(0, 4_000));
      case "takeback":
        if (typeof body.id !== "string") throw bad("Missing id");
        await chats.takeBack(id, body.id);
        return { ok: true };
      case "rename":
        if (typeof body.title !== "string") throw bad("Missing title");
        return chats.rename(id, clip(body.title, 400));
      case "remove":
        if (!session.turns) return { ok: await runs.remove(id) };
        await chats.remove(id);
        return { ok: true };
      case "cancel":
        if (session.turns) await chats.cancel(id);
        return { ok: true };
      case "stop-helper":
        if (typeof body.id !== "string") throw bad("Missing id");
        await chats.open.crew.stop(id, body.id);
        return { ok: true };
      case "stop-helpers":
        await chats.stopHelpers(id);
        return { ok: true };
      case "compact":
        return { ok: true, failed: session.turns ? await chats.compact(id) : undefined };
      case "seen":
        if (session.turns) await chats.seen(id);
        return { ok: true };
      case "again":
        if (!session.turns) runs.events.broadcast("session.updated", { session: store.updateSession(id, { updatedAt: Date.now() })! }, id);
        return { ok: true };
      case "config":
        if (body.configId === "mode" && typeof body.value === "string") return chats.mode(id, body.value);
        return { session, configOptions: [] };
      case "attach":
        return { session, configOptions: [] };
      case "warm":
        return { ok: true };
      case "check":
      case "undo":
        throw bad("OpenCode checks its own work in this chat. Ask for it in your own words.");
      default:
        return undefined;
    }
  }

  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, url: URL, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "sessions" || parts.length < 3 || parts.length > 5) return false;
    const id = decodeParam(parts[2]);
    const session = id ? store.getSession(id) : undefined;
    // The launcher and OpenCode say which run he wants to see: every open screen goes there.
    if (id && method === "POST" && parts[3] === "show" && parts.length === 4) {
      const shown = session && !session.hidden ? id : ((await runs.chats?.bring(id)) ?? null);
      if (!shown) return false;
      runs.events.broadcast("run.show", {}, shown);
      sendJson(res, 200, { ok: true, id: shown });
      return true;
    }
    if (!runs.chats || !id || !session?.inOpenCode || session.hidden) return false;
    const rest = parts[4] === undefined ? undefined : decodeParam(parts[4]);
    if (rest === null) return false;
    if (method === "GET" && parts[3] === "pictures" && rest) {
      const picture = await runs.chats.open.picture(id, rest);
      if (!picture) return false;
      // What a message holds does not change.
      res.writeHead(200, { "content-type": picture.type, "cache-control": "private, max-age=86400, immutable", "x-content-type-options": "nosniff" });
      res.end(picture.bytes);
      return true;
    }
    let answer: unknown;
    if (method === "GET" && session.turns) answer = await get(id, parts[3], rest, url);
    else if (method === "POST" && parts.length === 4) answer = await post(id, parts[3]!, await readJson(req, 24 * 1024 * 1024));
    if (answer === undefined) return false;
    sendJson(res, 200, answer as object);
    return true;
  };
}