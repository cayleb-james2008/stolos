// Lane 0 shared contract verification: schema compatibility, hook isolation, box mounts, and pluggable routes.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isValidState } from "../src/store-schema.ts";
import { Store } from "../src/store.ts";
import { defaultHooks, fireHook } from "../src/run/hooks.ts";
import { acpMounts } from "../src/box-acp.ts";
import { viewArgs } from "../src/box-view.ts";
import { createHttpServer } from "../src/server.ts";
import { Runs } from "../src/run/runs.ts";

test("store schema accepts both legacy v0.14 state and Lane 0 additive fields", () => {
  const baseSession = {
    id: "ses_1",
    projectId: "prj_1",
    fxSessionId: null,
    title: "Test",
    createdAt: 1,
    updatedAt: 1,
    status: "idle",
    turns: 0,
  };
  assert.equal(isValidState({ version: 1, projects: [], sessions: [baseSession] }), true);
  assert.equal(
    isValidState({
      version: 1,
      projects: [],
      sessions: [{ ...baseSession, engine: "opencode", savedBy: "opencode", worktree: { path: "/tmp/wt", branch: "feat/x", baseRef: "main" } }],
      settings: { vaultPath: "/tmp/v", intake: true, codeMode: true },
    }),
    true,
  );
  assert.equal(isValidState({ version: 1, projects: [], sessions: [{ ...baseSession, worktree: { path: 123 } }] }), false);
  assert.equal(isValidState({ version: 1, projects: [], sessions: [], settings: { codeMode: "yes" } }), false);
});

test("store intake and codeMode settings default on and persist cleanly", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-lane0-store-"));
  try {
    const store = new Store(dir);
    assert.equal(store.intakeOn(), true);
    assert.equal(store.codeModeOn(), true);
    store.setIntake(false);
    store.setCodeMode(false);
    store.saveNow();
    const reloaded = new Store(dir);
    reloaded.load();
    assert.equal(reloaded.intakeOn(), false);
    assert.equal(reloaded.codeModeOn(), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("defaultHooks and fireHook stay safe and swallow throwing hooks", async () => {
  const hooks = defaultHooks();
  const ctx = {
    sessionId: "s1",
    turnId: "t1",
    project: "/tmp/p",
    prompt: "hi",
    rec: { id: "s1", projectId: "p1", fxSessionId: null, title: "x", createdAt: 1, updatedAt: 1, status: "idle" as const, turns: 0 },
  };
  assert.equal(await hooks.resolveIntake(ctx), null);
  assert.equal(await hooks.resolveMemory(ctx), undefined);
  assert.equal(await hooks.onWrapUp(ctx), false);
  assert.ok(Array.isArray(acpMounts({ engine: "opencode" })));
  assert.doesNotThrow(() => fireHook(() => { throw new Error("boom"); }));
  assert.doesNotThrow(() => fireHook(async () => { throw new Error("async boom"); }));
});

test("createHttpServer wires Lane 3 memory/RSI hooks and Lane 4 wrap-up hook onto runs.hooks at startup", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-wire-"));
  const store = new Store(dir);
  store.load();
  const runs = new Runs({ store, idleMs: 0 });
  const defaults = { ...runs.hooks };
  const srv = createHttpServer({ runs, store, staticDir: dir, port: 0 });
  try {
    assert.notEqual(runs.hooks.resolveMemory, defaults.resolveMemory, "resolveMemory wired");
    assert.notEqual(runs.hooks.beforeTurn, defaults.beforeTurn, "beforeTurn wired");
    assert.notEqual(runs.hooks.afterTurn, defaults.afterTurn, "afterTurn wired");
    assert.notEqual(runs.hooks.onWrapUp, defaults.onWrapUp, "onWrapUp wired");
  } finally {
    srv.close();
    await runs.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("box-view mounts .local/lib/node_modules and .skill-library read-only when present", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-lane0-box-"));
  const project = path.join(tmp, "proj");
  fs.mkdirSync(project, { recursive: true });
  try {
    const { args } = viewArgs({ project, tmp, acp: { engine: "opencode" } }, [], [], null);
    const home = os.homedir();
    for (const rel of [".local/lib/node_modules", ".skill-library"]) {
      const full = path.join(home, rel);
      if (fs.existsSync(full)) {
        assert.ok(args.includes(full), `expected ${full} in bwrap viewArgs`);
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
