// An empty run he asks for again counts as made now; one with work in it keeps its time.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { boot, request } from "./server-kit.ts";

test("again moves an empty run's time to now and leaves one with work alone", async (t) => {
  const { dir, runs, store, server, port } = await boot();
  t.after(() => {
    runs.dispose();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const record = (id: string, turns: number) => store.addSession({ id, projectId: "p", title: "", createdAt: 1, updatedAt: 1, status: "idle", mode: "auto", turns } as never);
  record("empty", 0);
  record("worked", 2);
  const again = (id: string) => request(port, "POST", "/api/sessions/" + id + "/again", { headers: { "content-type": "application/json" }, body: "{}" });
  const before = Date.now();
  assert.equal((await again("empty")).status, 200);
  assert.equal((await again("worked")).status, 200);
  assert.ok(store.getSession("empty")!.updatedAt >= before);
  assert.equal(store.getSession("worked")!.updatedAt, 1);
});
