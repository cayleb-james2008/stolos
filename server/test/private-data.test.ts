import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

function mode(file: string): number {
  return fs.statSync(file).mode & 0o777;
}

test("private data dirs and files use 0700/0600 under umask 022 and tighten an existing data dir", async () => {
  const previousUmask = process.umask(0o022);
  try {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-private-"));
    try {
      const projectDir = path.join(base, "project");
      fs.mkdirSync(projectDir);
      const oldData = path.join(base, "old-data");
      fs.mkdirSync(oldData);
      fs.chmodSync(oldData, 0o755);
      const oldStore = new Store(oldData);
      assert.equal(mode(oldStore.dir), 0o700, "existing 0755 data dir is tightened on open");

      const dataDir = path.join(base, "data");
      const store = new Store(dataDir);
      store.load();
      const project = store.addProject(projectDir);
      const session = store.addSession({
        id: "ses_private",
        projectId: project.id,
        fxSessionId: null,
        title: "Private",
        createdAt: 1,
        updatedAt: 2,
        status: "idle",
        turns: 0,
      });
      store.saveNow();
      assert.equal(mode(dataDir), 0o700, "data dir is 0700");
      assert.equal(mode(store.statePath), 0o600, "state file is 0600");

      for (let i = 1; i <= 3; i++) {
        store.appendEvent({
          seq: i,
          at: i,
          sessionId: session.id,
          type: "message.delta",
          data: { role: "assistant", messageId: "m1", text: "chunk " + i },
        });
      }
      const sessionsDir = path.join(dataDir, "sessions");
      assert.equal(mode(sessionsDir), 0o700, "sessions dir is 0700");
      assert.equal(mode(store.sessionLogPath(session.id)), 0o600, "session log is 0600");
      assert.equal(store.compactSessionLog(session.id, { force: true }), true);
      assert.equal(mode(store.sessionLogPath(session.id)), 0o600, "compacted session log is 0600");

      store.saveSnapshot({
        id: "snap_private",
        sessionId: session.id,
        path: "a.txt",
        existed: true,
        beforeBase64: Buffer.from("old").toString("base64"),
        size: 3,
        at: 10,
      });
      assert.equal(mode(path.join(dataDir, "snapshots")), 0o700, "snapshots dir is 0700");
      assert.equal(mode(store.snapshotsDir(session.id)), 0o700, "snapshot session dir is 0700");
      assert.equal(mode(store.snapshotPath(session.id, "snap_private")), 0o600, "snapshot file is 0600");

      const engine = new Engine({ store, fxPath: FAKE_FX });
      try {
        const created = await engine.createSession(project.id);
        const logsDir = path.join(dataDir, "logs");
        assert.equal(mode(logsDir), 0o700, "logs dir is 0700");
        assert.equal(mode(path.join(logsDir, "fx-" + created.session.id + ".log")), 0o600, "fx log is 0600");
      } finally {
        await engine.dispose();
      }

      const staleLog = store.sessionLogPath("ses_stale");
      fs.writeFileSync(staleLog, "x\n");
      fs.chmodSync(staleLog, 0o644);
      store.appendEvent({ seq: 1, at: 1, sessionId: "ses_stale", type: "notice", data: {} });
      assert.equal(mode(staleLog), 0o600, "legacy wide session log is tightened on append");
      store.saveNow();
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  } finally {
    process.umask(previousUmask);
  }
});

test("a permission error tightening an existing data dir does not stop Store startup", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-private-chmod-"));
  const dir = path.join(base, "data");
  fs.mkdirSync(dir);
  fs.chmodSync(dir, 0o755);
  const originalChmod = fs.chmodSync;
  (fs as any).chmodSync = function (target: fs.PathLike, value: fs.Mode) {
    if (String(target) === dir) throw Object.assign(new Error("EPERM"), { code: "EPERM" });
    return originalChmod.call(fs, target, value);
  };
  try {
    assert.doesNotThrow(() => new Store(dir));
    assert.equal(mode(dir), 0o755, "dir mode stayed unchanged when chmod was refused");
  } finally {
    (fs as any).chmodSync = originalChmod;
    fs.rmSync(base, { recursive: true, force: true });
  }
});
