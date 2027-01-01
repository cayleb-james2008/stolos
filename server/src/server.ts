import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listSkills } from "./fleet.ts";
import { listCommands } from "./commands.ts";
import { validateConfiguredVaultPath, vaultFolder } from "./vault-path.ts";
import { projectNext } from "./memory.ts";
import { APP_VERSION } from "./version.ts";
import { expandHome, resolveWithin } from "./util.ts";
import type { Store } from "./store.ts";
import { addProject, knownProjects, removeProject } from "./run/projects.ts";
import { whichProject } from "./run/which-project.ts";
import type { Runs } from "./run/runs.ts";
import { decodeParam, readJson, sendJson } from "./http-io.ts";
import { createOnce } from "./once.ts";
import { createRequestGuard, serveStatic } from "./static-serving.ts";
import { openEventStream } from "./event-stream.ts";
import { Notifier } from "./notify.ts";
import { createPreview } from "./preview.ts";
import { servePiece } from "./piece-page.ts";
import { servePageFrame } from "./page-frame.ts";
import { MAX_RUN_SEARCH_LIMIT, parseRunSearchQuery, searchRuns, wordForWord } from "./run-search.ts";
import { createChatRoutes } from "./routes/chats.ts";
import { createSessionRoutes } from "./routes/sessions.ts";
import { createConnectionRoutes } from "./routes/connections.ts";
import { createLearnedRoutes } from "./routes/learned.ts";
import { createMemoryRoutes } from "./routes/memory.ts";
import { createSwarmRoutes } from "./routes/swarm.ts";
import { createWorkspaceRoutes } from "./routes/workspace.ts";
import { createTerminalRoutes } from "./routes/terminal.ts";
import { Practice } from "./practice/practice.ts";

export type HttpOptions = {
  runs: Runs;
  store: Store;
  staticDir: string;
  port: number;
};

/** Folders inside home, for the "open project" picker. */
function listFolders(raw: string): [number, unknown] {
  const home = fs.realpathSync(os.homedir());
  const real = resolveWithin(home, path.resolve(expandHome(raw)));
  if (!real || path.relative(home, real).split(path.sep).some((s) => s.startsWith("."))) return [400, { error: "Path must be inside your home folder" }];
  let st: fs.Stats;
  try {
    st = fs.statSync(real);
  } catch {
    return [404, { error: "Folder not found" }];
  }
  if (!st.isDirectory()) return [400, { error: "Not a directory" }];
  const dirs: { name: string; path: string }[] = [];
  try {
    for (const e of fs.readdirSync(real, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const target = path.join(real, e.name);
      let isDir = e.isDirectory();
      if (!isDir && e.isSymbolicLink()) {
        try {
          isDir = fs.statSync(target).isDirectory() && Boolean(resolveWithin(home, target));
        } catch {
          isDir = false;
        }
      }
      if (isDir) dirs.push({ name: e.name, path: target });
    }
  } catch {
    return [403, { error: "Cannot read folder" }];
  }
  dirs.sort((a, b) => a.name.localeCompare(b.name));
  return [200, { path: real, home, parent: real === home ? null : path.dirname(real), dirs: dirs.slice(0, 500) }];
}

export function createHttpServer({ runs, store, staticDir, port }: HttpOptions): http.Server {
  const guard = createRequestGuard(port);
  const answered = createOnce();
  const preview = createPreview(store);
  const chatRoutes = createChatRoutes({ runs, store, previewFor: preview.pathFor });
  const sessionRoutes = createSessionRoutes({ runs, store, previewFor: preview.pathFor });
  const connectionRoutes = createConnectionRoutes({ runs });
  const practice = new Practice(runs);
  const learnedRoutes = createLearnedRoutes({ practice });
  const memoryRoutes = createMemoryRoutes({ runs, store });
  const swarmRoutes = createSwarmRoutes({ runs, store });
  const workspaceRoutes = createWorkspaceRoutes({ runs, store });
  const terminalRoutes = createTerminalRoutes({ runs, store });
  const notifier = new Notifier(store);
  const quiet = runs.events.subscribe((ev) => notifier.see(ev));

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method || "GET";
      const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
      const pathname = url.pathname;
      // The guard and the routes read the same normalised path, so `..` cannot pass as a preview.
      if (!guard(req, res, pathname)) return;
      if (answered(req, res)) return;
      if (pathname.startsWith("/preview/")) return preview.serve(req, res, url);
      if (pathname === "/piece.html") return servePiece(req, res);
      if (pathname === "/page-frame.html") return servePageFrame(req, res);

      if (pathname === "/api/events" && method === "GET") {
        const window = url.searchParams.get("window");
        if (window) res.on("close", () => notifier.gone(window));
        return openEventStream(runs, req, res);
      }
      // The page says whether it is in front: then there is no need to tell him anything.
      if (pathname === "/api/front" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.window !== "string" || !body.window) return sendJson(res, 400, { error: "Missing window" });
        notifier.front(body.window.slice(0, 60), body.front === true);
        return sendJson(res, 200, { ok: true });
      }
      if (pathname === "/api/health" && method === "GET") {
        const state = runs.state();
        return sendJson(res, 200, { ok: true, name: "fleet-ide", version: APP_VERSION, core: state.core, box: state.box, fx: state.fx, logs: state.logs });
      }
      if (pathname === "/api/state" && method === "GET") {
        const bound = server.address();
        const address = typeof bound === "object" && bound ? { host: bound.address, port: bound.port } : { host: "127.0.0.1", port };
        return sendJson(res, 200, { ...runs.state(), server: address });
      }
      if (pathname === "/api/settings" && method === "POST") {
        const body = await readJson(req);
        const vault = typeof body.vaultPath === "string";
        const hasFlag = typeof body.practice === "boolean" || typeof body.intake === "boolean" || typeof body.codeMode === "boolean" || typeof body.notify === "boolean";
        if (!vault && !hasFlag) return sendJson(res, 400, { error: "Missing vaultPath" });
        if (vault) store.setVaultPath(validateConfiguredVaultPath(body.vaultPath as string, "Vault path"));
        if (typeof body.practice === "boolean") practice.switch(body.practice);
        if (typeof body.intake === "boolean") store.setIntake(body.intake);
        if (typeof body.codeMode === "boolean") store.setCodeMode(body.codeMode);
        if (typeof body.notify === "boolean") store.setNotify(body.notify);
        return sendJson(res, 200, { settings: runs.state().settings });
      }
      if (pathname === "/api/skills" && method === "GET") return sendJson(res, 200, { skills: listSkills(), commands: listCommands() });

      if (pathname === "/api/search/runs" && method === "GET") {
        const parsed = parseRunSearchQuery(url.searchParams.get("q") ?? "");
        if (!parsed.ok) return sendJson(res, 400, { error: parsed.error });
        const raw = url.searchParams.get("limit");
        const limit = raw === null ? undefined : Number(raw);
        if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > MAX_RUN_SEARCH_LIMIT)) return sendJson(res, 400, { error: "Bad limit" });
        const found = searchRuns(store, parsed.query, { limit });
        const there = (await runs.chats?.find(parsed.query, limit ?? MAX_RUN_SEARCH_LIMIT)) ?? [];
        return sendJson(res, 200, { ...found, results: wordForWord([...found.results, ...there].sort((a, b) => b.at - a.at)).slice(0, limit ?? MAX_RUN_SEARCH_LIMIT) });
      }

      if (pathname === "/api/fs/list" && method === "GET") return sendJson(res, ...listFolders(url.searchParams.get("path") || "~"));

      if (pathname === "/api/projects/for" && method === "GET") {
        const hit = whichProject(url.searchParams.get("text") ?? "", knownProjects(store));
        return sendJson(res, 200, { project: hit?.path ? { name: hit.name, path: hit.path } : null });
      }

      if (pathname === "/api/projects" && method === "POST") {
        const body = await readJson(req);
        const folder = typeof body.path === "string" ? body.path : "";
        if (!folder.trim()) return sendJson(res, 400, { error: "Missing path" });
        return sendJson(res, 201, { project: await addProject(runs, folder), state: runs.state() });
      }

      const parts = pathname.split("/").filter(Boolean);
      if (await connectionRoutes(req, res, method, parts)) return;
      if (await learnedRoutes(req, res, method, parts)) return;
      if (await memoryRoutes(req, res, method, url, parts)) return;
      if (await swarmRoutes(req, res, method, url, parts)) return;
      if (await workspaceRoutes(req, res, method, url, parts)) return;
      if (await terminalRoutes(req, res, method, url, parts)) return;

      if (parts[0] === "api" && parts[1] === "projects" && parts[2] && parts[3] === "next" && parts.length === 4 && method === "GET") {
        const id = decodeParam(parts[2]);
        if (id === null) return sendJson(res, 400, { error: "Bad project id" });
        const project = store.getProject(id);
        if (!project) return sendJson(res, 404, { error: "Unknown project" });
        return sendJson(res, 200, { points: projectNext(project.path, vaultFolder(store.getVaultPath())) });
      }

      if (parts[0] === "api" && parts[1] === "projects" && parts[2] && parts[3] === "remove" && method === "POST") {
        await readJson(req);
        const id = decodeParam(parts[2]);
        if (id === null) return sendJson(res, 400, { error: "Bad project id" });
        const ok = await removeProject(runs, id);
        return sendJson(res, ok ? 200 : 404, { ok });
      }

      if (await chatRoutes(req, res, method, url, parts)) return;
      if (await sessionRoutes(req, res, method, url, parts)) return;
      if (pathname.startsWith("/api/")) return sendJson(res, 404, { error: "Unknown API route" });
      return serveStatic(req, res, pathname, staticDir);
    } catch (err: any) {
      const status = typeof err?.status === "number" ? err.status : 500;
      if (!res.headersSent) sendJson(res, status, { error: String(err?.message || err || "error") });
      else res.end();
    }
  });

  server.on("close", () => (quiet(), void practice.close()));
  return server;
}
