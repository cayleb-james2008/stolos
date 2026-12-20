import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readProjectFile } from "../src/project-files.ts";
import { performFsWrite } from "../src/engine-writes.ts";
import type { Runtime } from "../src/engine-types.ts";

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
    snapshotKeys: new Set<string>(),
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

test("performFsWrite refuses a new file swapped to a symlink before creation", () => {
  const t = setup();
  const file = path.join(t.root, "fresh.txt");
  const secret = path.join(t.outside, "secret.txt");
  fs.writeFileSync(secret, "SECRET\n");
  const snapshots: unknown[] = [];
  const rt = {
    sessionId: "ses_race",
    turn: { id: "turn_race", startedAt: 1, edits: [], checks: [], done: false, sessionId: "ses_race" },
    snapshotKeys: new Set<string>(),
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
