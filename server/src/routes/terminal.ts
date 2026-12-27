// Sandboxed interactive project terminal over SSE + stdin/stop POST, running strictly inside bwrap.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import { boxCommand, boxStatus, prepareBox } from "../box.ts";
import { decodeParam, readJson, sendJson } from "../http-io.ts";
import type { Runs } from "../run/runs.ts";
import type { Store } from "../store.ts";
import { isSecretWorkspaceRoot } from "../util.ts";

const MAX_BUFFER_CHUNKS = 200;
const MAX_BUFFER_BYTES = 64 * 1024;
const MAX_INPUT_BYTES = 64 * 1024;
const KILL_GRACE_MS = 250;

type OutputChunk = { stream: "stdout" | "stderr"; data: string };
type TermSession = {
  id: string; proc: ChildProcess; pid: number; cwd: string; tmpDir: string;
  clients: Set<http.ServerResponse>; buffer: OutputChunk[]; bufferedBytes: number;
  ended: boolean; killTimer?: NodeJS.Timeout;
};

function resolveProject(store: Store, id: string): { root: string } | { status: number; error: string } {
  const session = store.getSession(id);
  if (!session || session.hidden) return { status: 404, error: "Unknown session" };
  const candidates = [session.worktree?.path, store.getProject(session.projectId)?.path].filter((p): p is string => Boolean(p));
  for (const folder of candidates) {
    if (isSecretWorkspaceRoot(folder)) continue;
    try {
      if (fs.statSync(folder).isDirectory()) return { root: fs.realpathSync(folder) };
    } catch {}
  }
  return { status: 404, error: "Workspace folder not found" };
}

function sendFrame(res: http.ServerResponse, event: string, data: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {}
}

function killExactPid(pid: number, signal: NodeJS.Signals): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    process.kill(pid, signal);
  } catch {}
}

export function createTerminalRoutes({ store }: { runs: Runs; store: Store }) {
  const terms = new Map<string, TermSession>();

  const cleanupTmp = (tmpDir: string) => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  };

  const stopTerm = (sessionId: string): boolean => {
    const term = terms.get(sessionId);
    if (!term) return false;
    terms.delete(sessionId);
    if (term.killTimer) {
      clearTimeout(term.killTimer);
      term.killTimer = undefined;
    }
    if (!term.ended) {
      killExactPid(term.pid, "SIGTERM");
      term.killTimer = setTimeout(() => {
        if (!term.ended) killExactPid(term.pid, "SIGKILL");
      }, KILL_GRACE_MS);
      term.killTimer.unref?.();
    }
    for (const client of term.clients) {
      sendFrame(client, "exit", { code: null, signal: "SIGTERM", stopped: true });
      try {
        client.end();
      } catch {}
    }
    term.clients.clear();
    return true;
  };

  const cleanupAll = () => {
    for (const id of [...terms.keys()]) stopTerm(id);
  };
  process.once("exit", cleanupAll);

  const pushChunk = (term: TermSession, stream: "stdout" | "stderr", data: string) => {
    const chunk: OutputChunk = { stream, data };
    term.buffer.push(chunk);
    term.bufferedBytes += Buffer.byteLength(data);
    while (term.buffer.length > MAX_BUFFER_CHUNKS || term.bufferedBytes > MAX_BUFFER_BYTES) {
      const dropped = term.buffer.shift();
      if (!dropped) break;
      term.bufferedBytes -= Buffer.byteLength(dropped.data);
    }
    for (const client of term.clients) sendFrame(client, "output", chunk);
  };

  const startTerm = async (sessionId: string, cwd: string): Promise<TermSession> => {
    const existing = terms.get(sessionId);
    if (existing && !existing.ended) return existing;
    await prepareBox(cwd);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-term-"));
    let cmd: ReturnType<typeof boxCommand>;
    try {
      cmd = boxCommand({ project: cwd, tmp: tmpDir, env: { TERM: "xterm-256color" } }, ["/bin/bash", "--noprofile", "--norc"]);
    } catch (err) {
      cleanupTmp(tmpDir);
      throw err;
    }
    const proc = spawn(cmd.command, cmd.args, { stdio: ["pipe", "pipe", "pipe"] });
    if (!proc.pid) {
      cleanupTmp(tmpDir);
      throw new Error("Could not start sandboxed shell");
    }
    const term: TermSession = {
      id: sessionId, proc, pid: proc.pid, cwd, tmpDir,
      clients: new Set(), buffer: [], bufferedBytes: 0, ended: false,
    };
    terms.set(sessionId, term);
    proc.stdout?.setEncoding("utf8");
    proc.stderr?.setEncoding("utf8");
    proc.stdout?.on("data", (chunk: string) => pushChunk(term, "stdout", chunk));
    proc.stderr?.on("data", (chunk: string) => pushChunk(term, "stderr", chunk));
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (term.ended) return;
      term.ended = true;
      if (term.killTimer) {
        clearTimeout(term.killTimer);
        term.killTimer = undefined;
      }
      if (terms.get(sessionId) === term) terms.delete(sessionId);
      for (const client of term.clients) {
        sendFrame(client, "exit", { code, signal });
        try {
          client.end();
        } catch {}
      }
      term.clients.clear();
      cleanupTmp(tmpDir);
    };
    proc.on("exit", finish);
    proc.on("error", () => finish(1, null));
    return term;
  };

  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, _url: URL, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "sessions" || parts[3] !== "terminal" || parts.length !== 5) return false;
    const action = parts[4];
    if (!["stream", "input", "stop", "resize"].includes(action!)) return false;
    const id = decodeParam(parts[2]!);
    if (!id) {
      sendJson(res, 400, { error: "Bad session id" });
      return true;
    }
    const resolved = resolveProject(store, id);
    if ("error" in resolved) {
      sendJson(res, resolved.status, { error: resolved.error });
      return true;
    }

    if (action === "stream") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed" });
        return true;
      }
      const status = boxStatus();
      if (!status.ready) {
        sendJson(res, 503, { error: "Sandboxed terminal unavailable: " + status.missing.join("; ") });
        return true;
      }
      const term = await startTerm(id, resolved.root);
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      term.clients.add(res);
      sendFrame(res, "ready", { pid: term.pid, cwd: term.cwd, boxed: true });
      for (const chunk of term.buffer) sendFrame(res, "output", chunk);
      const ping = setInterval(() => {
        if (!res.destroyed && !res.writableEnded) res.write(": ping\n\n");
      }, 15_000);
      ping.unref?.();
      const detach = () => {
        clearInterval(ping);
        term.clients.delete(res);
        if (term.clients.size === 0 && terms.get(id) === term) stopTerm(id);
      };
      req.on("close", detach);
      res.on("close", detach);
      res.on("error", detach);
      return true;
    }

    if (method !== "POST") {
      sendJson(res, 405, { error: "Method not allowed" });
      return true;
    }
    const body = await readJson(req);
    if (action === "stop") {
      sendJson(res, 200, { ok: true, stopped: stopTerm(id) });
      return true;
    }
    if (action === "resize") {
      sendJson(res, 200, { ok: true });
      return true;
    }
    const raw = typeof body.data === "string" ? body.data : typeof body.command === "string" ? (body.command.endsWith("\n") ? body.command : body.command + "\n") : null;
    if (raw === null) {
      sendJson(res, 400, { error: "Missing terminal input" });
      return true;
    }
    if (Buffer.byteLength(raw) > MAX_INPUT_BYTES) {
      sendJson(res, 413, { error: "Input too large" });
      return true;
    }
    const term = terms.get(id);
    if (!term || term.ended || !term.proc.stdin?.writable) {
      sendJson(res, 409, { error: "Terminal is not running" });
      return true;
    }
    term.proc.stdin.write(raw);
    sendJson(res, 200, { ok: true });
    return true;
  };
}
