import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Runs } from "../src/run/runs.ts";
import { createHttpServer } from "../src/server.ts";

// Never his own Fleet: a test that wants one names it.
process.env.FLEET_IDE_FLEET_REPO ??= path.join(os.tmpdir(), "no-fleet");

export type Res = { status: number; headers: http.IncomingHttpHeaders; text: string };

export function request(port: number, method: string, url: string, opts: { headers?: Record<string, string>; body?: string } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: url, method, headers: opts.headers || {} }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d.toString()));
      res.on("end", () => resolve({ status: res.statusCode || 0, headers: res.headers, text }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

export async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-http-"));
  const web = path.join(dir, "web");
  fs.mkdirSync(web);
  fs.writeFileSync(path.join(web, "index.html"), "<!doctype html><title>Fleet IDE</title><div id=root>root</div>");
  fs.writeFileSync(path.join(web, "app.js"), "console.log(1)");
  const store = new Store(path.join(dir, "data"));
  store.load();
  const runs = new Runs({ store, fxPath: path.join(dir, "missing-fx") });
  const server = createHttpServer({ runs, store, staticDir: web, port: 1 });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return { dir, runs, store, server, port };
}
