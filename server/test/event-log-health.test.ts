import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Runs } from "../src/run/runs.ts";
import { createHttpServer } from "../src/server.ts";
import type { FleetEvent } from "../src/types.ts";

type Res = { status: number; headers: http.IncomingHttpHeaders; text: string };

function request(port: number, method: string, url: string, headers: Record<string, string> = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: url, method, headers }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d.toString()));
      res.on("end", () => resolve({ status: res.statusCode || 0, headers: res.headers, text }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("append failure shows a live warning and health flag, and recovery clears them", { timeout: 10000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-log-health-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const runs = new Runs({ store, fxPath: path.join(dir, "missing-fx") });
  const server = createHttpServer({ runs, store, staticDir: path.join(dir, "web"), port: 1 });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const host = "127.0.0.1:" + port;
  const events: FleetEvent[] = [];
  runs.subscribe((ev) => events.push(ev));
  try {
    const project = store.addProject(projectDir);
    const sid = "ses_log_health";
    store.addSession({ id: sid, projectId: project.id, fxSessionId: null, title: "Log health", createdAt: 1, updatedAt: 1, status: "idle", turns: 0 });
    assert.deepEqual(store.logStatus(), { incomplete: false, droppedEvents: 0, error: null });

    // A regular file at the sessions path makes every append in this episode fail.
    const sessionsDir = path.join(store.dir, "sessions");
    fs.writeFileSync(sessionsDir, "blocked for test");
    runs.events.emit(sid, "notice", { text: "first-live-only", tone: "info" });
    runs.events.emit(sid, "notice", { text: "second-live-only", tone: "info" });

    const warnings = () =>
      events.filter((e) => e.type === "notice" && e.data.tone === "warn" && /^This run is not being saved: /.test(String(e.data.text)));
    assert.equal(warnings().length, 1, "one live warning per failure episode");
    assert.ok(String(warnings()[0].data.text).length <= 400, "warning text is bounded");
    assert.ok(events.some((e) => e.data.text === "first-live-only"), "failed event still broadcasts live");
    assert.ok(events.some((e) => e.data.text === "second-live-only"), "later failed event still broadcasts live");

    const failing = store.logStatus();
    assert.equal(failing.incomplete, true);
    assert.equal(failing.droppedEvents, 2);
    assert.ok(typeof failing.error === "string" && failing.error.length > 0, "active failure carries the error");
    const health = await request(port, "GET", "/api/health", { host });
    assert.equal(health.status, 200);
    const healthLogs = JSON.parse(health.text).logs;
    assert.equal(healthLogs.incomplete, true);
    assert.equal(healthLogs.droppedEvents, 2);
    assert.ok(healthLogs.error);
    const state = await request(port, "GET", "/api/state", { host });
    assert.equal(state.status, 200);
    const stateLogs = JSON.parse(state.text).logs;
    assert.equal(stateLogs.incomplete, true);
    assert.equal(stateLogs.droppedEvents, 2);

    // Restore the sessions path; the next successful append clears the failure state.
    fs.rmSync(sessionsDir, { force: true });
    runs.events.emit(sid, "notice", { text: "third-persisted", tone: "info" });
    assert.deepEqual(store.logStatus(), { incomplete: false, droppedEvents: 0, error: null });
    const healthAfter = JSON.parse((await request(port, "GET", "/api/health", { host })).text).logs;
    assert.deepEqual(healthAfter, { incomplete: false, droppedEvents: 0, error: null });
    const stateAfter = JSON.parse((await request(port, "GET", "/api/state", { host })).text).logs;
    assert.deepEqual(stateAfter, { incomplete: false, droppedEvents: 0, error: null });

    const recovery = events.find((e) => e.type === "notice" && /^Runs are being saved again/.test(String(e.data.text)));
    assert.ok(recovery, "recovery notice is emitted");
    assert.equal(recovery?.data.tone, "warn");

    const disk = store.readEvents(sid).map((e) => String(e.data.text));
    assert.equal(disk.includes("first-live-only"), false, "first dropped event is absent from disk");
    assert.equal(disk.includes("second-live-only"), false, "second dropped event is absent from disk");
    assert.equal(disk.includes("third-persisted"), true, "successful event persists");
    assert.equal(disk.some((text) => /^Runs are being saved again/.test(text)), true, "recovery notice persists for reload");
  } finally {
    store.saveNow();
    runs.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a turn whose end was lost to a full disk does not look busy for ever", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-log-lost-"));
  const store = new Store(path.join(dir, "data"));
  store.load();
  const runs = new Runs({ store, fxPath: path.join(dir, "missing-fx") });
  try {
    const sid = "ses_lost_end";
    store.addSession({ id: sid, projectId: store.addProject(dir).id, fxSessionId: null, title: "t", createdAt: 1, updatedAt: 1, status: "running", turns: 1 });
    runs.events.emit(sid, "turn.started", { turnId: "t1" });
    const page = () => runs.events.eventsPage(sid).events.map((e) => [e.type, e.data.word ?? e.data.stopReason ?? null]);
    assert.deepEqual(page(), [["turn.started", null]], "still at work");
    store.updateSession(sid, { status: "error" });
    assert.deepEqual(page(), [["turn.started", null], ["result", "STOPPED"], ["turn.ended", "not_saved"]]);
    assert.equal(store.readEvents(sid).length, 1, "nothing is added to the log");
    runs.events.emit(sid, "turn.ended", { turnId: "t1", stopReason: "end_turn" });
    assert.deepEqual(page().at(-1), ["turn.ended", "end_turn"]);
  } finally {
    runs.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
