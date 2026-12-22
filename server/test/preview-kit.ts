// A listening server with one project and one session, and a request that gives the bytes back.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { boot, request } from "./server-kit.ts";

export type Raw = { status: number; headers: http.IncomingHttpHeaders; body: Buffer; text: string };

/** Sends the path exactly as written, so `..` reaches the server as a hostile client would send it. */
export function raw(port: number, method: string, url: string, headers: Record<string, string> = {}): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: url, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (d) => chunks.push(d));
      res.on("end", () => {
        const body = Buffer.concat(chunks);
        resolve({ status: res.statusCode || 0, headers: res.headers, body, text: body.toString() });
      });
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error("no answer in 5 s: " + url)));
    req.end();
  });
}

export function write(folder: string, name: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
  fs.writeFileSync(path.join(folder, name), data);
}

export async function project() {
  const booted = await boot();
  const folder = path.join(booted.dir, "project");
  fs.mkdirSync(folder);
  const added = booted.store.addProject(folder);
  booted.store.addSession({ id: "ses_prev", projectId: added.id, fxSessionId: null, title: "Preview", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  const session = await request(booted.port, "GET", "/api/sessions/ses_prev", { headers: { host: "127.0.0.1:" + booted.port } });
  const base: string = JSON.parse(session.text).preview;
  const close = async () => {
    await booted.runs.dispose();
    booted.server.closeAllConnections();
    booted.server.close();
    fs.rmSync(booted.dir, { recursive: true, force: true });
  };
  return { ...booted, folder: added.path, projectId: added.id, base, close };
}
