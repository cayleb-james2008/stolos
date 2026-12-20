import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { coreInfo } from "./gate.ts";
import { policyInfo } from "./policy.ts";
import { listSkills } from "./fleet.ts";
import { APP_VERSION, type Engine } from "./engine.ts";
import { normalizePromptImages } from "./tools.ts";
import { searchWorkspace } from "./search.ts";
import { expandHome, isSecretWorkspacePath, resolveWithin } from "./util.ts";
import type { Store } from "./store.ts";
import { pagingMeta, parseSessionPageQuery, sendSessionEventsPage } from "./session-paging-http.ts";
import { decodeParam, readJson, sendJson } from "./http-io.ts";
import { hasHiddenSegment, listProjectFolder, projectRelative, readProjectFile, requestedHasHiddenSegment } from "./project-files.ts";
import { createRequestGuard, serveStatic } from "./static-serving.ts";
import { openEventStream } from "./event-stream.ts";
import { MAX_RUN_SEARCH_LIMIT, parseRunSearchQuery, searchRuns } from "./run-search.ts";

export type HttpOptions = {
  engine: Engine;
  store: Store;
  staticDir: string;
  port: number;
};

export function createHttpServer(opts: HttpOptions): http.Server {
  const { engine, store, staticDir, port } = opts;
  const guard = createRequestGuard(port);

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method || "GET";
      const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
      if (!guard(req, res)) return;
      const pathname = url.pathname;

      // ---- SSE stream ----
      if (pathname === "/api/events" && method === "GET") {
        openEventStream(engine, req, res);
        return;
      }

      // ---- API ----
      if (pathname === "/api/health" && method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          name: "fleet-ide",
          version: APP_VERSION,
          core: coreInfo(),
          policy: policyInfo(),
          fx: { path: engine.fxPath, ready: engine.fxReady() },
        });
      }
      if (pathname === "/api/state" && method === "GET") {
        const bound = server.address();
        const serverAddr =
          typeof bound === "object" && bound
            ? { host: bound.address, port: bound.port }
            : { host: "127.0.0.1", port };
        return sendJson(res, 200, { ...engine.getState(), server: serverAddr });
      }
      if (pathname === "/api/skills" && method === "GET") {
        return sendJson(res, 200, { skills: listSkills() });
      }

      if (pathname === "/api/search/runs" && method === "GET") {
        const parsed = parseRunSearchQuery(url.searchParams.get("q") ?? "");
        if (!parsed.ok) return sendJson(res, 400, { error: parsed.error });
        let limit: number | undefined;
        const rawLimit = url.searchParams.get("limit");
        if (rawLimit !== null) {
          const n = Number(rawLimit);
          if (!Number.isInteger(n) || n < 1 || n > MAX_RUN_SEARCH_LIMIT) return sendJson(res, 400, { error: "Bad limit" });
          limit = n;
        }
        return sendJson(res, 200, searchRuns(store, parsed.query, { limit }));
      }

      if (pathname === "/api/lessons" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.note !== "string" || !body.note.trim()) return sendJson(res, 400, { error: "Missing note" });
        return sendJson(res, 200, await engine.recordLesson(body.note));
      }

      if (pathname === "/api/fs/list" && method === "GET") {
        const home = fs.realpathSync(os.homedir());
        const raw = url.searchParams.get("path") || "~";
        const requested = path.resolve(expandHome(raw));
        const real = resolveWithin(home, requested);
        if (!real) return sendJson(res, 400, { error: "Path must be inside your home folder" });
        if (path.relative(home, real).split(path.sep).some((s) => s.startsWith("."))) return sendJson(res, 400, { error: "Path must be inside your home folder" });
        let st: fs.Stats;
        try {
          st = fs.statSync(real);
        } catch {
          return sendJson(res, 404, { error: "Folder not found" });
        }
        if (!st.isDirectory()) return sendJson(res, 400, { error: "Not a directory" });
        const dirs: Array<{ name: string; path: string }> = [];
        try {
          for (const e of fs.readdirSync(real, { withFileTypes: true })) {
            if (e.name.startsWith(".")) continue;
            let isDir = e.isDirectory();
            if (!isDir && e.isSymbolicLink()) {
              try {
                const target = path.join(real, e.name);
                isDir = fs.statSync(target).isDirectory() && Boolean(resolveWithin(home, target));
              } catch {
                isDir = false;
              }
            }
            if (isDir) dirs.push({ name: e.name, path: path.join(real, e.name) });
          }
        } catch {
          return sendJson(res, 403, { error: "Cannot read folder" });
        }
        dirs.sort((a, b) => a.name.localeCompare(b.name));
        return sendJson(res, 200, {
          path: real,
          home,
          parent: real === home ? null : path.dirname(real),
          dirs: dirs.slice(0, 500),
        });
      }

      if (pathname === "/api/projects" && method === "POST") {
        const body = await readJson(req);
        const folder = typeof body.path === "string" ? body.path : "";
        if (!folder.trim()) return sendJson(res, 400, { error: "Missing path" });
        const project = store.addProject(folder);
        return sendJson(res, 201, { project, state: engine.getState() });
      }

      const parts = pathname.split("/").filter(Boolean); // ["api", ...]
      if (parts[0] === "api" && parts[1] === "projects" && parts[2] && (parts[3] === "files" || parts[3] === "file") && parts.length === 4 && method === "GET") {
        const id = decodeParam(parts[2]);
        if (id === null) return sendJson(res, 400, { error: "Bad project id" });
        const project = store.getProject(id);
        if (!project) return sendJson(res, 404, { error: "Unknown project" });
        const requested = url.searchParams.get("path") || "";
        if (requestedHasHiddenSegment(project.path, requested)) {
          return sendJson(res, 400, { error: "Hidden paths are not previewed" });
        }
        const abs = resolveWithin(project.path, requested);
        if (!abs) return sendJson(res, 400, { error: "Path must be inside the workspace" });
        if (hasHiddenSegment(projectRelative(project.path, abs))) {
          return sendJson(res, 400, { error: "Hidden paths are not previewed" });
        }
        if (isSecretWorkspacePath(project.path, abs) || isSecretWorkspacePath(project.path, path.resolve(project.path, requested))) {
          return sendJson(res, 400, { error: "Secret files are not previewed" });
        }
        let st: fs.Stats;
        try {
          st = fs.statSync(abs);
        } catch {
          return sendJson(res, 404, { error: "Path not found" });
        }
        if (parts[3] === "files") {
          if (!st.isDirectory()) return sendJson(res, 400, { error: "Not a directory" });
          try {
            return sendJson(res, 200, listProjectFolder(project.path, abs));
          } catch {
            return sendJson(res, 403, { error: "Cannot read folder" });
          }
        }
        try {
          return sendJson(res, 200, readProjectFile(project.path, abs));
        } catch (err: any) {
          if (typeof err?.status === "number") throw err;
          return sendJson(res, 403, { error: "Cannot read file" });
        }
      }

      if (parts[0] === "api" && parts[1] === "projects" && parts[2] && parts[3] === "search" && parts.length === 4 && method === "GET") {
        const id = decodeParam(parts[2]);
        if (id === null) return sendJson(res, 400, { error: "Bad project id" });
        const project = store.getProject(id);
        if (!project) return sendJson(res, 404, { error: "Unknown project" });
        const q = url.searchParams.get("q") || "";
        if (q.length > 200) return sendJson(res, 400, { error: "Search query is too long" });
        const found = await searchWorkspace(project.path, q);
        return sendJson(res, 200, found);
      }

      if (parts[0] === "api" && parts[1] === "projects" && parts[2] && parts[3] === "remove" && method === "POST") {
        await readJson(req);
        const id = decodeParam(parts[2]);
        if (id === null) return sendJson(res, 400, { error: "Bad project id" });
        const sessionIds = store.listSessions(id).map((s) => s.id);
        for (const s of store.listSessions(id)) {
          await engine.closeRuntime(s.id, { destroy: true });
        }
        const ok = store.removeProject(id);
        if (ok) {
          for (const sid of sessionIds) engine.broadcast("session.removed", { id: sid, projectId: id }, sid);
          engine.broadcast("project.removed", { id, sessionIds });
        }
        return sendJson(res, ok ? 200 : 404, { ok });
      }

      if (parts[0] === "api" && parts[1] === "sessions" && parts[2] && parts[3] === "snapshots") {
        const id = decodeParam(parts[2]);
        if (id === null) return sendJson(res, 400, { error: "Bad session id" });
        const session = store.getSession(id);
        if (!session) return sendJson(res, 404, { error: "Unknown session" });
        if (parts.length === 4 && method === "GET") {
          return sendJson(res, 200, { snapshots: store.listSnapshots(id) });
        }
        if (parts.length === 6 && parts[5] === "restore" && method === "POST") {
          await readJson(req);
          const snapId = decodeParam(parts[4]);
          if (snapId === null) return sendJson(res, 400, { error: "Bad snapshot id" });
          const out = await engine.restoreSnapshot(id, snapId);
          return sendJson(res, 200, out);
        }
        return sendJson(res, 404, { error: "Unknown snapshot route" });
      }

      if (parts[0] === "api" && parts[1] === "sessions" && parts[2] && parts[3] === "events" && parts.length === 4 && method === "GET") {
        const id = decodeParam(parts[2]);
        if (id === null) return sendJson(res, 400, { error: "Bad session id" });
        if (!store.getSession(id)) return sendJson(res, 404, { error: "Unknown session" });
        return sendSessionEventsPage(res, url, id, engine);
      }

      if (parts[0] === "api" && parts[1] === "sessions" && parts[2]) {
        const id = decodeParam(parts[2]);
        if (id === null) return sendJson(res, 400, { error: "Bad session id" });
        if (parts.length === 3 && method === "GET") {
          const session = store.getSession(id);
          if (!session) return sendJson(res, 404, { error: "Unknown session" });
          const q = parseSessionPageQuery(url, "eventsLimit");
          if (!q.ok) return sendJson(res, 400, { error: q.error });
          const page = engine.eventsPage(id, { before: q.before, limit: q.limit });
          return sendJson(res, 200, { session, events: page.events, metaEvents: page.metaEvents, paging: pagingMeta(page) });
        }
        const action = parts[3];
        if (parts.length === 4 && method === "POST") {
          const body = await readJson(req, 24 * 1024 * 1024);
          switch (action) {
            case "prompt": {
              let images;
              try {
                images = normalizePromptImages(body.images);
              } catch (err) {
                return sendJson(res, 400, { error: String((err as Error).message || err) });
              }
              const text = typeof body.text === "string" ? body.text : "";
              if (!text.trim() && images.length === 0) return sendJson(res, 400, { error: "Missing text" });
              const r = await engine.prompt(id, text, images);
              return sendJson(res, 200, r);
            }
            case "steer": {
              if (typeof body.text !== "string") return sendJson(res, 400, { error: "Missing text" });
              return sendJson(res, 200, await engine.steer(id, body.text));
            }
            case "cancel":
              return sendJson(res, 200, engine.cancel(id));
            case "permission": {
              if (typeof body.requestId !== "string") return sendJson(res, 400, { error: "Missing requestId" });
              const optionId = typeof body.optionId === "string" && body.optionId ? body.optionId : null;
              return sendJson(res, 200, await engine.resolvePermission(id, body.requestId, optionId));
            }
            case "config": {
              if (typeof body.configId !== "string" || body.value === undefined) return sendJson(res, 400, { error: "Missing configId or value" });
              const configOptions = await engine.setConfig(id, body.configId, String(body.value));
              return sendJson(res, 200, { configOptions });
            }
            case "compact":
              return sendJson(res, 200, await engine.compact(id));
            case "rename": {
              if (typeof body.title !== "string") return sendJson(res, 400, { error: "Missing title" });
              return sendJson(res, 200, await engine.rename(id, body.title));
            }
            case "retro": {
              if (typeof body.note !== "string") return sendJson(res, 400, { error: "Missing note" });
              return sendJson(res, 200, await engine.retro(id, body.note));
            }
            case "attach":
              return sendJson(res, 200, await engine.attachSession(id));
            case "close":
              await engine.closeRuntime(id, { onlyIfIdle: body.onlyIfIdle === true });
              return sendJson(res, 200, { ok: true });
            case "remove": {
              await engine.closeRuntime(id, { destroy: true });
              const ok = store.removeSession(id);
              if (ok) engine.broadcast("session.removed", { id }, id);
              return sendJson(res, ok ? 200 : 404, { ok });
            }
            default:
              return sendJson(res, 404, { error: "Unknown session action" });
          }
        }
      }

      if (pathname === "/api/sessions" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.projectId !== "string") return sendJson(res, 400, { error: "Missing projectId" });
        const out = await engine.createSession(body.projectId);
        return sendJson(res, 201, out);
      }

      if (pathname.startsWith("/api/")) {
        return sendJson(res, 404, { error: "Unknown API route" });
      }

      return serveStatic(req, res, pathname, staticDir);
    } catch (err: any) {
      const status = typeof err?.status === "number" ? err.status : 500;
      const message = String(err?.message || err || "error");
      if (!res.headersSent) sendJson(res, status, { error: message });
      else res.end();
    }
  });

  return server;
}
