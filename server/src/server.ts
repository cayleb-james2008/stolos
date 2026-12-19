import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { coreInfo } from "./gate.ts";
import { listSkills } from "./fleet.ts";
import { APP_VERSION, type Engine } from "./engine.ts";
import { normalizePromptImages } from "./tools.ts";
import { searchWorkspace } from "./search.ts";
import { missingBuildBody } from "./buildPage.ts";
import { expandHome, isSecretWorkspacePath, resolveWithin } from "./util.ts";
import type { Store } from "./store.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json",
};

function decodeParam(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(data);
}

async function readJson(req: http.IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<Record<string, any>> {
  const type = String(req.headers["content-type"] || "").toLowerCase();
  if (type.split(";", 1)[0].trim() !== "application/json") {
    throw Object.assign(new Error("Expected application/json"), { status: 415 });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer);
    size += buf.length;
    if (size > maxBytes) throw Object.assign(new Error("Body too large"), { status: 413 });
    chunks.push(buf);
  }
  if (size === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Invalid JSON body"), { status: 400 });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw Object.assign(new Error("Invalid JSON body"), { status: 400 });
  }
  return parsed as Record<string, any>;
}

const MAX_FILE_PREVIEW = 512 * 1024;
const MAX_DIR_ENTRIES = 1000;

function projectRelative(root: string, abs: string): string {
  const rel = path.relative(root, abs);
  return rel === "." ? "" : rel.split(path.sep).join("/");
}

function hasHiddenSegment(rel: string): boolean {
  return rel.split("/").some((seg) => seg.length > 0 && seg.startsWith("."));
}

function requestedHasHiddenSegment(projectRoot: string, requested: string): boolean {
  if (!requested) return false;
  const raw = path.isAbsolute(requested) ? path.relative(projectRoot, requested) : requested;
  return raw.split(/[\\/]/).some((seg) => seg.startsWith(".") && seg !== "." && seg !== "..");
}

function listProjectFolder(root: string, abs: string) {
  const rel = projectRelative(root, abs);
  const entries: Array<{ name: string; path: string; kind: "dir" | "file"; size?: number }> = [];
  // Name-sort first, then stop after MAX+1 visible entries: resolving/stat-ing every entry in a
  // huge folder (tens of thousands) would block the event loop for seconds before the cap applies.
  const dirents = fs
    .readdirSync(abs, { withFileTypes: true })
    .filter((e) => !e.name.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const e of dirents) {
    if (entries.length > MAX_DIR_ENTRIES) break;
    const entryRel = rel ? rel + "/" + e.name : e.name;
    const target = resolveWithin(root, entryRel);
    if (!target) continue;
    if (hasHiddenSegment(projectRelative(root, target))) continue;
    if (isSecretWorkspacePath(root, target) || isSecretWorkspacePath(root, path.resolve(root, entryRel))) continue;
    if (e.isDirectory()) {
      entries.push({ name: e.name, path: entryRel, kind: "dir" });
      continue;
    }
    if (e.isFile()) {
      let size: number;
      try {
        size = fs.statSync(target).size;
      } catch {
        continue;
      }
      entries.push({ name: e.name, path: entryRel, kind: "file", size });
      continue;
    }
    // Symlink or special file: stat the resolved target to classify it.
    let st: fs.Stats;
    try {
      st = fs.statSync(target);
    } catch {
      continue;
    }
    if (st.isDirectory()) entries.push({ name: e.name, path: entryRel, kind: "dir" });
    else if (st.isFile()) entries.push({ name: e.name, path: entryRel, kind: "file", size: st.size });
  }
  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const parentRel = rel ? path.posix.dirname(rel) : "";
  return {
    path: rel,
    name: rel ? path.basename(abs) : path.basename(root),
    parent: rel ? (parentRel === "." ? "" : parentRel) : null,
    entries: entries.slice(0, MAX_DIR_ENTRIES),
    truncated: entries.length > MAX_DIR_ENTRIES,
  };
}

function readProjectFile(root: string, abs: string) {
  const st = fs.statSync(abs);
  if (!st.isFile()) throw Object.assign(new Error("Not a file"), { status: 400 });
  const size = st.size;
  const take = Math.min(size, MAX_FILE_PREVIEW);
  const buf = Buffer.alloc(take);
  const fd = fs.openSync(abs, "r");
  let read = 0;
  try {
    while (read < take) {
      const n = fs.readSync(fd, buf, read, take - read, read);
      if (n <= 0) break;
      read += n;
    }
  } finally {
    fs.closeSync(fd);
  }
  const data = buf.subarray(0, read);
  const truncated = size > read;
  let binary = data.includes(0);
  let content: string | null = null;
  if (!binary) {
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(data, { stream: truncated });
    } catch {
      binary = true;
    }
  }
  return {
    path: projectRelative(root, abs),
    size,
    binary,
    truncated,
    content: binary ? null : content,
  };
}

export type HttpOptions = {
  engine: Engine;
  store: Store;
  staticDir: string;
  port: number;
};

export function createHttpServer(opts: HttpOptions): http.Server {
  const { engine, store, staticDir, port } = opts;
  const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  function guard(req: http.IncomingMessage, res: http.ServerResponse): boolean {
    const localPort = req.socket.localPort;
    const allowedHosts = new Set([...hosts, `127.0.0.1:${localPort}`, `localhost:${localPort}`]);
    const allowedOrigins = new Set([...origins, `http://127.0.0.1:${localPort}`, `http://localhost:${localPort}`]);
    const host = String(req.headers.host || "");
    if (!allowedHosts.has(host)) {
      sendJson(res, 403, { error: "Forbidden host" });
      return false;
    }
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(String(origin))) {
      sendJson(res, 403, { error: "Forbidden origin" });
      return false;
    }
    const site = req.headers["sec-fetch-site"];
    if (site && site !== "same-origin" && site !== "none") {
      sendJson(res, 403, { error: "Cross-site request blocked" });
      return false;
    }
    return true;
  }

  function sendMissingBuild(res: http.ServerResponse): void {
    const body = missingBuildBody();
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-length": Buffer.byteLength(body),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    });
    res.end(body);
  }

  function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }
    let rel = decodeParam(pathname);
    if (rel === null) {
      sendJson(res, 400, { error: "Bad request path" });
      return;
    }
    if (rel === "/" || rel === "") rel = "/index.html";
    const isRoot = rel === "/index.html";
    let abs: string;
    try {
      const relPath = rel.replace(/^\/+/, "") || ".";
      const resolved = resolveWithin(staticDir, relPath);
      if (!resolved) {
        sendJson(res, 403, { error: "Forbidden" });
        return;
      }
      abs = resolved;
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        const index = resolveWithin(staticDir, path.join(relPath, "index.html"));
        if (!index) {
          sendJson(res, 403, { error: "Forbidden" });
          return;
        }
        abs = index;
      }
    } catch {
      if (isRoot) sendMissingBuild(res);
      else sendJson(res, 404, { error: "Not found" });
      return;
    }
    let body: Buffer;
    try {
      body = fs.readFileSync(abs);
    } catch {
      if (isRoot) sendMissingBuild(res);
      else sendJson(res, 404, { error: "Not found" });
      return;
    }
    const ext = path.extname(abs).toLowerCase();
    const mime = MIME[ext] || "application/octet-stream";
    const base = path.basename(abs);
    const cache = base === "index.html" ? "no-store" : /-[A-Za-z0-9_-]{6,}\./.test(base) ? "public, max-age=31536000, immutable" : "public, max-age=300";
    res.writeHead(200, {
      "content-type": mime,
      "content-length": body.length,
      "cache-control": cache,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method || "GET";
      const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
      if (!guard(req, res)) return;
      const pathname = url.pathname;

      // ---- SSE stream ----
      if (pathname === "/api/events" && method === "GET") {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        });
        res.write("retry: 1500\n\n");
        res.write("event: hello\ndata: " + JSON.stringify({ at: Date.now() }) + "\n\n");
        const unsub = engine.subscribe((ev) => {
          try {
            res.write("event: fleet\ndata: " + JSON.stringify(ev) + "\n\n");
          } catch {
            // connection closing
          }
        });
        const ping = setInterval(() => {
          try {
            res.write(": ping\n\n");
          } catch {
            // ignore
          }
        }, 15000);
        ping.unref?.();
        req.on("close", () => {
          clearInterval(ping);
          unsub();
        });
        return;
      }

      // ---- API ----
      if (pathname === "/api/health" && method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          name: "fleet-ide",
          version: APP_VERSION,
          core: coreInfo(),
          fx: { path: engine.fxPath, ready: engine.fxReady() },
        });
      }
      if (pathname === "/api/state" && method === "GET") {
        return sendJson(res, 200, engine.getState());
      }
      if (pathname === "/api/skills" && method === "GET") {
        return sendJson(res, 200, { skills: listSkills() });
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

      if (parts[0] === "api" && parts[1] === "sessions" && parts[2]) {
        const id = decodeParam(parts[2]);
        if (id === null) return sendJson(res, 400, { error: "Bad session id" });
        if (parts.length === 3 && method === "GET") {
          const session = store.getSession(id);
          if (!session) return sendJson(res, 404, { error: "Unknown session" });
          return sendJson(res, 200, { session, events: engine.eventsFor(id) });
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
              return sendJson(res, 200, engine.resolvePermission(id, body.requestId, optionId));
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

      return serveStatic(req, res, pathname);
    } catch (err: any) {
      const status = typeof err?.status === "number" ? err.status : 500;
      const message = String(err?.message || err || "error");
      if (!res.headersSent) sendJson(res, status, { error: message });
      else res.end();
    }
  });

  return server;
}
