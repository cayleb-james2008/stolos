// His terminal over SSE + stdin/stop POST. The shell itself lives with its run (run/shells.ts), strictly inside bwrap.
import fs from "node:fs";
import type http from "node:http";
import os from "node:os";
import { boxStatus } from "../box.ts";
import { inside } from "../box-git.ts";
import { decodeParam, readJson, sendJson } from "../http-io.ts";
import type { Runs } from "../run/runs.ts";
import type { Store } from "../store.ts";
import { isSecretWorkspaceRoot } from "../util.ts";

const MAX_INPUT_BYTES = 64 * 1024;
function resolveProject(store: Store, id: string): { root: string } | { status: number; error: string } {
  const session = store.getSession(id);
  if (!session || session.hidden) return { status: 404, error: "Unknown session" };
  const candidates = [store.getProject(session.projectId)?.path].filter((p): p is string => Boolean(p));
  for (const folder of candidates) {
    if (isSecretWorkspaceRoot(folder)) continue;
    try {
      if (fs.statSync(folder).isDirectory()) return { root: fs.realpathSync(folder) };
    } catch {}
  }
  return { status: 404, error: "The project's folder was not found" };
}

function sendFrame(res: http.ServerResponse, event: string, data: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {}
}

export function createTerminalRoutes({ runs, store }: { runs: Runs; store: Store }) {
  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, _url: URL, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "sessions" || parts[3] !== "terminal" || parts.length !== 5) return false;
    const action = parts[4];
    if (!["stream", "input", "stop", "resize", "interrupt", "give"].includes(action!)) return false;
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
      const begin = () => res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      // A page cannot read why a stream failed, so what stands in the way is the one thing this stream says.
      const cannot = (why: string, again: boolean): true => {
        begin();
        sendFrame(res, "cannot", { why, again });
        res.end();
        return true;
      };
      if (inside(os.homedir(), resolved.root)) return cannot("This chat works in your home folder. A terminal opens only in a chat that has the folder of a project.", false);
      const status = boxStatus();
      if (!status.ready) return cannot("The terminal cannot start here: " + status.missing.join("; "), true);
      let shell: Awaited<ReturnType<typeof runs.shells.open>>;
      try {
        shell = await runs.shells.open(id, resolved.root);
      } catch (err) {
        return cannot("The terminal could not start: " + (err as Error).message, true);
      }
      begin();
      sendFrame(res, "ready", { pid: shell.pid, cwd: shell.cwd, boxed: true, room: runs.shells.madeRoom(id) });
      const ping = setInterval(() => {
        if (!res.destroyed && !res.writableEnded) res.write(": ping\n\n");
      }, 15_000);
      ping.unref?.();
      // Looking away leaves the shell running.
      const detach = runs.shells.attach(id, {
        output: (chunk) => sendFrame(res, "output", chunk),
        jobs: (jobs) => sendFrame(res, "jobs", jobs),
        exit: (said) => {
          sendFrame(res, "exit", said);
          res.end();
        },
      });
      const away = () => {
        clearInterval(ping);
        detach?.();
      };
      if (!detach) res.end();
      res.on("close", away);
      res.on("error", away);
      return true;
    }

    if (method !== "POST") {
      sendJson(res, 405, { error: "Method not allowed" });
      return true;
    }
    const body = await readJson(req);
    if (action === "stop") {
      sendJson(res, 200, { ok: true, stopped: runs.shells.stop(id) });
      return true;
    }
    if (action === "resize") {
      sendJson(res, 200, { ok: true });
      return true;
    }
    // Ctrl+C for one command, or a waiting line given to the program that asks.
    if (action === "interrupt" || action === "give") {
      sendJson(res, 200, { ok: runs.shells[action](id, Number(body.job)) });
      return true;
    }
    if (typeof body.command === "string" && Buffer.byteLength(body.command) <= MAX_INPUT_BYTES) {
      const ran = runs.shells.run(id, body.command.replace(/\n+$/, ""), Number(body.job) || Date.now());
      sendJson(res, ran ? 200 : 409, ran ? { ok: true } : { error: "Terminal is not running" });
      return true;
    }
    const raw = typeof body.data === "string" ? body.data : typeof body.command === "string" ? body.command : null;
    if (raw === null) {
      sendJson(res, 400, { error: "Missing terminal input" });
      return true;
    }
    if (Buffer.byteLength(raw) > MAX_INPUT_BYTES) {
      sendJson(res, 413, { error: "Input too large" });
      return true;
    }
    if (!runs.shells.write(id, raw)) {
      sendJson(res, 409, { error: "Terminal is not running" });
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  };
}
