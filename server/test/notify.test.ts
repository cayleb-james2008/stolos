// A run that finishes, asks or stops with an error while he is elsewhere gets one desktop notification, and only then.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { Notifier } from "../src/notify.ts";
import { Store } from "../src/store.ts";
import { boot, request } from "./server-kit.ts";

function watch(t: { after: (fn: () => unknown) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-notify-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const store = new Store(dir);
  store.load();
  const rec = (id: string, more = {}) => store.addSession({ id, projectId: "p", fxSessionId: null, title: "The " + id, createdAt: 0, updatedAt: 0, status: "idle", mode: "auto", turns: 1, ...more });
  rec("run");
  rec("practice", { practice: { rules: [] } });
  const shown: string[][] = [];
  const notifier = new Notifier(store, (title, line) => void shown.push([title, line]));
  const see = (type: string, at: number, data: Record<string, unknown> = {}, sessionId = "run") => notifier.see({ seq: 1, at, sessionId, type, data });
  /** A request that took so many seconds and ended so. */
  const turn = (seconds: number, data: Record<string, unknown> = { stopReason: "end_turn" }, id = "run") => {
    see("turn.started", 1000, {}, id);
    see("turn.ended", 1000 + seconds * 1000, data, id);
  };
  return { store, notifier, shown, see, turn };
}

test("only a request longer than ten seconds says it finished, with the run's title and nothing else", (t) => {
  const { shown, turn } = watch(t);
  turn(4);
  turn(10);
  assert.deepEqual(shown, []);
  turn(11);
  turn(30, { stopReason: "error", error: "the words of the agent" });
  turn(30, { stopReason: "refusal" });
  turn(30, { stopReason: "cancelled" });
  assert.deepEqual(shown, [["The run", "Finished"], ["The run", "Stopped with an error"], ["The run", "Stopped with an error"]]);
});

test("a question says so however soon it comes, and practice says nothing", (t) => {
  const { shown, see, turn } = watch(t);
  see("turn.started", 1000);
  see("ask", 1500, { title: "what it wants to run" });
  turn(30, undefined, "practice");
  see("ask", 2000, {}, "practice");
  assert.deepEqual(shown, [["The run", "Asks you something"]]);
});

test("with a window in front, or switched off, nothing is said", (t) => {
  const { shown, notifier, store, turn } = watch(t);
  notifier.front("a", false);
  notifier.front("b", true);
  turn(30);
  assert.equal(shown.length, 0);
  notifier.front("b", false);
  turn(30);
  assert.equal(shown.length, 1);
  // A window that closed while it was in front is in front no longer.
  notifier.front("b", true);
  notifier.gone("b");
  turn(30);
  assert.equal(shown.length, 2);
  store.setNotify(false);
  turn(30);
  assert.equal(shown.length, 2);
});

test("through the server: the page says where it is, and notify-send gets the title", async (t) => {
  const { dir, runs, store, server, port } = await boot();
  const bin = path.join(dir, "bin"), log = path.join(dir, "notified");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "notify-send"), `#!/bin/sh\nprintf '%s|' "$@" >> "${log}"\necho >> "${log}"\n`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = bin + path.delimiter + before;
  t.after(async () => {
    process.env.PATH = before;
    server.closeAllConnections();
    server.close();
    await runs.dispose();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const project = store.addProject(dir);
  const { session } = await runs.create(project.id);
  await runs.rename(session.id, "-- Fix the footer");
  const front = (window: string, on: boolean) => request(port, "POST", "/api/front", { headers: { "content-type": "application/json" }, body: JSON.stringify({ window, front: on }) });
  const ask = () => runs.events.emit(session.id, "ask", { id: "q", title: "secret words" });
  const said = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []);
  const settle = () => new Promise((done) => setTimeout(done, 400));

  assert.equal((await front("w1", true)).status, 200);
  ask();
  await settle();
  assert.deepEqual(said(), []);
  await front("w1", false);
  ask();
  await settle();
  assert.deepEqual(said(), ["--app-name=Stolos|--|-- Fix the footer|Asks you something|"]);

  const res = await request(port, "POST", "/api/settings", { headers: { "content-type": "application/json" }, body: JSON.stringify({ notify: false }) });
  assert.equal(JSON.parse(res.text).settings.notify, false);
  ask();
  await settle();
  assert.equal(said().length, 1);
});
