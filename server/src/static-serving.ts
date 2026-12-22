import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { missingBuildBody } from "./buildPage.ts";
import { resolveWithin } from "./util.ts";
import { MIME, decodeParam, sendJson } from "./http-io.ts";
import { isPreviewRead } from "./preview.ts";

export function createRequestGuard(port: number): (req: http.IncomingMessage, res: http.ServerResponse, pathname: string) => boolean {
const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

function guard(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  const localPort = req.socket.localPort;
  const allowedHosts = new Set([...hosts, `127.0.0.1:${localPort}`, `localhost:${localPort}`]);
  const allowedOrigins = new Set([...origins, `http://127.0.0.1:${localPort}`, `http://localhost:${localPort}`]);
  const host = String(req.headers.host || "");
  if (!allowedHosts.has(host)) {
    sendJson(res, 403, { error: "Forbidden host" });
    return false;
  }
  // Reading a preview needs its token instead: a sandboxed page's own files count as another site's.
  if (isPreviewRead(req.method, pathname)) return true;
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
  return guard;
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

export function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string, staticDir: string): void {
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
  let rootUsable = false;
  try {
    rootUsable = fs.statSync(fs.realpathSync(staticDir)).isDirectory();
  } catch {
    // Missing or unreadable static root.
  }
  if (!rootUsable) {
    if (isRoot) sendMissingBuild(res);
    else sendJson(res, 404, { error: "Not found" });
    return;
  }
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
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}
