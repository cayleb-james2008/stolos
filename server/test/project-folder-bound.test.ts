import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { createHttpServer } from "../src/server.ts";

type Res = { status: number; text: string };

function request(port: number, url: string): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: url, headers: { host: "127.0.0.1:" + port } }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d.toString()));
      res.on("end", () => resolve({ status: res.statusCode || 0, text }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("listing a huge folder stops at the cap instead of resolving every entry first", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-folder-"));
  const projectDir = path.join(dir, "project");
  const many = path.join(projectDir, "many");
  fs.mkdirSync(many, { recursive: true });
  for (let i = 0; i < 40000; i++) {
    fs.writeFileSync(path.join(many, "f" + String(i).padStart(5, "0") + ".txt"), "x");
  }
  const web = path.join(dir, "web");
  fs.mkdirSync(web);
  fs.writeFileSync(path.join(web, "index.html"), "<title>Fleet</title>");
  const store = new Store(path.join(dir, "data"));
  store.load();
  const project = store.addProject(projectDir);
  const engine = new Engine({ store, fxPath: path.join(dir, "missing-fx") });
  const server = createHttpServer({ engine, store, staticDir: web, port: 1 });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const started = Date.now();
    const res = await request(port, "/api/projects/" + project.id + "/files?path=many");
    const elapsed = Date.now() - started;
    assert.equal(res.status, 200);
    const body = JSON.parse(res.text);
    assert.equal(body.entries.length, 1000);
    assert.equal(body.truncated, true);
    assert.ok(elapsed < 1500, "folder listing took " + elapsed + "ms for 40000 entries");
  } finally {
    engine.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});