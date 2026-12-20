import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readProjectFile } from "../src/project-files.ts";
import { performFsWrite } from "../src/engine-writes.ts";
import type { Runtime } from "../src/engine-types.ts";

const SRC_DIR = path.join(import.meta.dirname, "..", "src");
const PROJECT_FILES_URL = pathToFileURL(path.join(SRC_DIR, "project-files.ts")).href;
const ENGINE_REQUEST_URL = pathToFileURL(path.join(SRC_DIR, "engine-request.ts")).href;
const ENGINE_WRITES_URL = pathToFileURL(path.join(SRC_DIR, "engine-writes.ts")).href;

function runChild(script: string, env: Record<string, string>, timeout = 3000) {
  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    timeout,
    env: { ...process.env, ...env },
  });
}

function makeFifo(dir: string, name: string): string {
  const fifo = path.join(dir, name);
  execFileSync("mkfifo", [fifo]);
  return fifo;
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-file-race-"));
  const root = path.join(dir, "project");
  const outside = path.join(dir, "outside");
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  return { dir, root, outside };
}

function swapOnOpen(target: string, linkTarget: string, callNumber = 1) {
  const realOpen = fs.openSync;
  let calls = 0;
  let swapped = false;
  (fs as any).openSync = function (p: fs.PathLike, flags: any, mode?: any) {
    if (String(p) === target) {
      calls += 1;
      if (!swapped && calls === callNumber) {
        swapped = true;
        try {
          fs.unlinkSync(target);
        } catch {
          // may not exist yet for a new file
        }
        fs.symlinkSync(linkTarget, target);
      }
    }
    return mode === undefined ? (realOpen as any).call(fs, p, flags) : (realOpen as any).call(fs, p, flags, mode);
  };
  return () => {
    (fs as any).openSync = realOpen;
  };
}

test("readProjectFile refuses a file swapped to a symlink before open", () => {
  const t = setup();
  const file = path.join(t.root, "note.txt");
  const secret = path.join(t.outside, "secret.txt");
  fs.writeFileSync(file, "safe\n");
  fs.writeFileSync(secret, "SECRET\n");
  const restore = swapOnOpen(file, secret);
  try {
    assert.throws(() => readProjectFile(t.root, file), (err: any) => err.code === "ELOOP" && /symbolic link/i.test(err.message));
    assert.equal(fs.readFileSync(secret, "utf8"), "SECRET\n");
  } finally {
    restore();
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("performFsWrite refuses a file swapped to a symlink before the write open", () => {
  const t = setup();
  const file = path.join(t.root, "note.txt");
  const secret = path.join(t.outside, "secret.txt");
  fs.writeFileSync(file, "old\n");
  fs.writeFileSync(secret, "SECRET\n");
  const snapshots: unknown[] = [];
  const rt = {
    sessionId: "ses_race",
    turn: { id: "turn_race", startedAt: 1, edits: [], checks: [], done: false, sessionId: "ses_race" },
    snapshotKeys: new Map<string, string>(),
  } as unknown as Runtime;
  const ctx = {
    store: { saveSnapshot: (snap: unknown) => snapshots.push(snap) } as any,
    isDisposed: () => false,
    tick: () => 10,
  };
  // First open checks existing bytes; second open is the write target. Swap right before the write.
  const restore = swapOnOpen(file, secret, 2);
  try {
    assert.throws(
      () => performFsWrite(ctx, rt, { path: t.root }, file, "new\n", "tc1", "tc1"),
      /symbolic link refused/i,
    );
    assert.equal(fs.readFileSync(secret, "utf8"), "SECRET\n");
    assert.equal(snapshots.length, 0);
    assert.equal(rt.turn?.edits.length, 0);
  } finally {
    restore();
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("readProjectFile rejects a FIFO quickly instead of hanging", () => {
  const t = setup();
  const fifo = makeFifo(t.root, "pipe.txt");
  const script = `
    import { readProjectFile } from ${JSON.stringify(PROJECT_FILES_URL)};
    try {
      readProjectFile(process.env.ROOT, process.env.FIFO);
      console.log(JSON.stringify({ ok: true }));
    } catch (err) {
      console.log(JSON.stringify({ ok: false, code: err.code, status: err.status, message: err.message }));
    }
  `;
  try {
    const res = runChild(script, { ROOT: t.root, FIFO: fifo });
    assert.equal(res.error, undefined, "FIFO preview must fail quickly instead of timing out: " + String(res.stderr || ""));
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout.trim());
    assert.equal(out.ok, false);
    assert.equal(out.status, 400);
    assert.match(out.message, /not a regular file/i);
  } finally {
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("fs/read_text_file rejects a FIFO quickly instead of hanging", () => {
  const t = setup();
  makeFifo(t.root, "note.txt");
  const script = `
    import { handleRequest } from ${JSON.stringify(ENGINE_REQUEST_URL)};
    let result = null;
    const conn = {
      respond: (id, value) => { result = { ok: true, value }; },
      respondError: (id, code, message) => { result = { ok: false, code, message }; },
    };
    const rt = { sessionId: "ses_b30", conn, turn: null, tools: new Map(), permissions: new Map() };
    const ctx = {
      store: {
        getSession: () => ({ id: "ses_b30", projectId: "prj_b30" }),
        getProject: () => ({ id: "prj_b30", path: process.env.ROOT }),
      },
      emit: () => {},
      performFsWrite: () => {},
    };
    handleRequest(ctx, rt, "fs/read_text_file", { path: "note.txt" }, 1);
    console.log(JSON.stringify(result));
  `;
  try {
    const res = runChild(script, { ROOT: t.root });
    assert.equal(res.error, undefined, "FIFO agent read must fail quickly instead of timing out: " + String(res.stderr || ""));
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout.trim());
    assert.equal(out.ok, false);
    assert.equal(out.code, -32002);
    assert.match(out.message, /read failed:.*not a regular file/i);
  } finally {
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("performFsWrite rejects a FIFO quickly instead of hanging", () => {
  const t = setup();
  const fifo = makeFifo(t.root, "pipe.txt");
  const script = `
    import { performFsWrite } from ${JSON.stringify(ENGINE_WRITES_URL)};
    const snapshots = [];
    const rt = {
      sessionId: "ses_b30",
      turn: { id: "turn_b30", startedAt: 1, edits: [], checks: [], done: false, sessionId: "ses_b30" },
      snapshotKeys: new Map(),
    };
    const ctx = {
      store: { saveSnapshot: (snap) => snapshots.push(snap), deleteSnapshot: () => true },
      isDisposed: () => false,
      tick: () => 10,
    };
    let out;
    try {
      performFsWrite(ctx, rt, { path: process.env.ROOT }, process.env.FIFO, "new\\n", "tc_b30", "tc_b30");
      out = { ok: true };
    } catch (err) {
      out = { ok: false, code: err.code, status: err.status, message: err.message };
    }
    console.log(JSON.stringify({ ...out, snapshots: snapshots.length, edits: rt.turn.edits.length }));
  `;
  try {
    const res = runChild(script, { ROOT: t.root, FIFO: fifo });
    assert.equal(res.error, undefined, "FIFO write must fail quickly instead of timing out: " + String(res.stderr || ""));
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout.trim());
    assert.equal(out.ok, false);
    assert.equal(out.status, 400);
    assert.match(out.message, /not a regular file/i);
    assert.equal(out.snapshots, 0);
    assert.equal(out.edits, 0);
  } finally {
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("a failed large write preserves the original file and leaves no temp, snapshot or edit", () => {
  const t = setup();
  const file = path.join(t.root, "big.bin");
  const original = Buffer.alloc(3 * 1024 * 1024, 0x61);
  fs.writeFileSync(file, original);
  const snapshots: unknown[] = [];
  const rt = {
    sessionId: "ses_b30_big",
    turn: { id: "turn_b30_big", startedAt: 1, edits: [], checks: [], done: false, sessionId: "ses_b30_big" },
    snapshotKeys: new Map<string, string>(),
  } as unknown as Runtime;
  const ctx = {
    store: { saveSnapshot: (snap: unknown) => snapshots.push(snap), deleteSnapshot: () => true } as any,
    isDisposed: () => false,
    tick: () => 10,
  };
  const realWrite = fs.writeFileSync;
  let injected = 0;
  (fs as any).writeFileSync = function (target: any, data: any, options?: any) {
    if (typeof target === "number") {
      injected += 1;
      realWrite.call(fs, target, Buffer.alloc(16, 0x62));
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    }
    return realWrite.call(fs, target, data, options);
  };
  try {
    assert.throws(
      () => performFsWrite(ctx, rt, { path: t.root }, file, "replacement\n", "tc_big", "tc_big"),
      (err: any) => err.code === "ENOSPC",
    );
    const kept = fs.readFileSync(file);
    assert.equal(kept.length, original.length, "the original file length stays intact");
    assert.equal(kept.equals(original), true, "the original file bytes stay intact");
    assert.deepEqual(fs.readdirSync(t.root), ["big.bin"], "no temporary file is left behind");
    assert.equal(snapshots.length, 0);
    assert.equal(rt.turn?.edits.length, 0, "a failed write records no edit");
    assert.equal(injected, 1, "the write failure came from the write path");
  } finally {
    (fs as any).writeFileSync = realWrite;
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("an atomic overwrite preserves file mode and replaces the target inode", () => {
  const t = setup();
  const file = path.join(t.root, "note.txt");
  fs.writeFileSync(file, "old\n");
  fs.chmodSync(file, 0o600);
  const before = fs.statSync(file);
  const snapshots: any[] = [];
  const rt = {
    sessionId: "ses_b30_atomic",
    turn: { id: "turn_b30_atomic", startedAt: 1, edits: [], checks: [], done: false, sessionId: "ses_b30_atomic" },
    snapshotKeys: new Map<string, string>(),
  } as unknown as Runtime;
  const ctx = {
    store: { saveSnapshot: (snap: unknown) => snapshots.push(snap), deleteSnapshot: () => true } as any,
    isDisposed: () => false,
    tick: () => 10,
  };
  try {
    performFsWrite(ctx, rt, { path: t.root }, file, "new\n", "tc_atomic", "tc_atomic");
    assert.equal(fs.readFileSync(file, "utf8"), "new\n");
    assert.equal(fs.statSync(file).mode & 0o777, 0o600, "file mode is preserved");
    assert.notEqual(fs.statSync(file).ino, before.ino, "the target is replaced by a renamed temp file");
    assert.deepEqual(fs.readdirSync(t.root), ["note.txt"]);
    assert.equal(snapshots.length, 1);
    assert.equal(snapshots[0].beforeBase64, Buffer.from("old\n").toString("base64"));
  } finally {
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("performFsWrite refuses a new file swapped to a symlink before creation", () => {
  const t = setup();
  const file = path.join(t.root, "fresh.txt");
  const secret = path.join(t.outside, "secret.txt");
  fs.writeFileSync(secret, "SECRET\n");
  const snapshots: unknown[] = [];
  const rt = {
    sessionId: "ses_race",
    turn: { id: "turn_race", startedAt: 1, edits: [], checks: [], done: false, sessionId: "ses_race" },
    snapshotKeys: new Map<string, string>(),
  } as unknown as Runtime;
  const ctx = {
    store: { saveSnapshot: (snap: unknown) => snapshots.push(snap) } as any,
    isDisposed: () => false,
    tick: () => 10,
  };
  const restore = swapOnOpen(file, secret, 1);
  try {
    assert.throws(
      () => performFsWrite(ctx, rt, { path: t.root }, file, "new\n", "tc2", "tc2"),
      (err: any) => ["EEXIST", "ELOOP"].includes(err.code),
    );
    assert.equal(fs.readFileSync(secret, "utf8"), "SECRET\n");
    assert.equal(snapshots.length, 0);
    assert.equal(rt.turn?.edits.length, 0);
  } finally {
    restore();
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});
