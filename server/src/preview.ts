// Hands a project's files to the app's own window, for pictures and built pages shown in the chat.
// What is served here was written by the agent, so every answer is sandboxed and kept away from the app's API.
import crypto from "node:crypto";
import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { pipeline } from "node:stream";
import { MIME, decodeParam } from "./http-io.ts";
import { findFile } from "./preview-files.ts";
import type { Store } from "./store.ts";

const MAX_BYTES = 50 * 1024 * 1024;
const ADDRESS = /^\/preview\/([A-Za-z0-9_-]{22})\/(.*)$/;

/** A sandboxed page has no origin, so these reads are the one thing let past the cross-site checks. */
export const isPreviewRead = (method: string | undefined, pathname: string): boolean =>
  (method === "GET" || method === "HEAD") && ADDRESS.test(pathname);

/** `own` is the one folder of this computer the page may load from; without it, nothing. */
function policy(own: string | null): string {
  const sources = own ? own + " https: data: blob: 'unsafe-inline' 'unsafe-eval'" : "'none'";
  return "sandbox allow-scripts allow-forms allow-pointer-lock; default-src " + sources +
    "; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";
}

/** One range as [first, last] byte, or null when it is malformed or holds nothing. */
function byteRange(header: string, size: number): [number, number] | null {
  const found = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!found || (!found[1] && !found[2])) return null;
  const [, from, to] = found;
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start <= end ? [start, end] : null;
}

export function createPreview(store: Store) {
  // In memory only: a new daemon makes new addresses.
  const tokens = new Map<string, string>();
  const projects = new Map<string, string>();

  function pathFor(projectId: string): string {
    let token = tokens.get(projectId);
    if (!token) {
      token = crypto.randomBytes(16).toString("base64url");
      tokens.set(projectId, token);
      projects.set(token, projectId);
    }
    return "/preview/" + token + "/";
  }

  function serve(req: http.IncomingMessage, res: http.ServerResponse, url: URL): void {
    const [, token, rest] = ADDRESS.exec(url.pathname) ?? [];
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("access-control-allow-origin", "*");
    // The guard has already held the Host header to a loopback name of this server.
    res.setHeader("content-security-policy", policy(token ? "http://" + req.headers.host + "/preview/" + token + "/" : null));
    const stop = (status: number) => void res.writeHead(status).end();
    if (req.method !== "GET" && req.method !== "HEAD") return stop(405);

    const project = token ? store.getProject(projects.get(token) ?? "") : undefined;
    const parts = rest?.split("/").map(decodeParam) ?? [];
    if (!project || parts.includes(null)) return stop(404);
    const file = findFile(project.path, parts as string[]);
    if (!file) return stop(404);
    if (file === "folder") return void res.writeHead(308, { location: url.pathname + "/" + url.search }).end();

    const { fd, size, name } = file;
    const asked = req.headers.range;
    const range = asked === undefined ? null : byteRange(asked, size);
    const refused = size > MAX_BYTES ? 413 : asked !== undefined && !range ? 416 : 0;
    if (refused) {
      fs.closeSync(fd);
      if (refused === 416) res.setHeader("content-range", "bytes */" + size);
      return stop(refused);
    }
    const [start, end] = range ?? [0, size - 1];
    if (range) res.setHeader("content-range", "bytes " + start + "-" + end + "/" + size);
    res.writeHead(range ? 206 : 200, {
      "content-type": MIME[path.extname(name).toLowerCase()] || "application/octet-stream",
      "content-length": end - start + 1,
      "accept-ranges": "bytes",
    });
    if (req.method === "HEAD" || !size) {
      fs.closeSync(fd);
      return void res.end();
    }
    // The stream closes the file; a reader who leaves early is not an error worth reporting.
    pipeline(fs.createReadStream("", { fd, start, end }), res, () => {});
  }

  return { pathFor, serve };
}
