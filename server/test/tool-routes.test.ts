// The settings routes for his tool servers: the list with what each offers, and ask, always or off.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { request, boot } from "./server-kit.ts";

const FAKE = path.join(import.meta.dirname, "fixtures", "fake-tools.mjs");

test("GET /api/tools lists each server with its tools or why it does not answer, and POST sets its use", async () => {
  const { dir, runs, store, server, port } = await boot();
  const previous = process.env.XDG_CONFIG_HOME;
  const xdg = path.join(dir, "xdg");
  fs.mkdirSync(path.join(xdg, "opencode"), { recursive: true });
  fs.writeFileSync(
    path.join(xdg, "opencode", "opencode.json"),
    JSON.stringify({
      mcp: {
        blender: { type: "local", command: [process.execPath, FAKE] },
        broken: { type: "local", command: [process.execPath, FAKE], environment: { FAKE_BROKEN: "1" } },
      },
    }),
  );
  process.env.XDG_CONFIG_HOME = xdg;
  const host = "127.0.0.1:" + port;
  const get = async () => JSON.parse((await request(port, "GET", "/api/tools", { headers: { host } })).text).tools;
  const post = (name: string, body: unknown) =>
    request(port, "POST", "/api/tools/" + name, {
      headers: { host, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  try {
    const first = await get();
    assert.equal(first.length, 2);
    const blender = first.find((t: any) => t.name === "blender");
    assert.deepEqual(blender, { name: "blender", title: "Blender", use: "ask", tools: 4 });
    const broken = first.find((t: any) => t.name === "broken");
    assert.equal(broken.tools, null);
    assert.equal(typeof broken.note, "string");
    assert.ok(broken.note.length > 0, "says why it does not answer");

    for (const use of ["always", "off", "ask"]) {
      const res = await post("blender", { use });
      assert.equal(res.status, 200);
      assert.equal((await get()).find((t: any) => t.name === "blender").use, use);
      assert.equal(store.toolUse("blender"), use);
    }
    assert.equal((await post("blender", { use: "sometimes" })).status, 400);
    assert.equal((await post("blender", {})).status, 400);
    assert.equal((await post("nope", { use: "always" })).status, 404);
    assert.equal((await post("blender", { use: "always" })).status, 200);
    assert.equal(runs.servers.use("blender"), "always");
  } finally {
    if (previous === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previous;
    runs.dispose();
    server.close();
  }
});
