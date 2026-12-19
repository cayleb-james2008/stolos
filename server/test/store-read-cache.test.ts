import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("readEvents stays correct across appends, external rewrites, and removal", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  store.addSession({ id: "s", projectId: "p", fxSessionId: null, title: "S", createdAt: 1, updatedAt: 1, status: "idle", turns: 0 });
  store.appendEvent({ seq: 1, at: 1, sessionId: "s", type: "notice", data: { text: "one" } });
  assert.equal(store.readEvents("s").length, 1);

  // Append through the store: the next read must see both events.
  store.appendEvent({ seq: 2, at: 2, sessionId: "s", type: "notice", data: { text: "two" } });
  const after = store.readEvents("s");
  assert.equal(after.length, 2);
  assert.equal(after[1].seq, 2);

  // External rewrite (compaction/another writer) with a forced newer mtime must be picked up.
  const file = path.join(dir, "sessions", "s.jsonl");
  const rewritten = JSON.stringify({ seq: 9, at: 9, sessionId: "s", type: "notice", data: { text: "rewritten" } }) + "\n";
  fs.writeFileSync(file, rewritten);
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(file, future, future);
  const reread = store.readEvents("s");
  assert.equal(reread.length, 1);
  assert.equal(reread[0].seq, 9);

  // Tail limits still slice the full parsed log.
  store.appendEvent({ seq: 10, at: 10, sessionId: "s", type: "notice", data: {} });
  const tail = store.readEvents("s", 1);
  assert.equal(tail.length, 1);
  assert.equal(tail[0].seq, 10);

  store.removeSession("s");
  assert.deepEqual(store.readEvents("s"), []);
});