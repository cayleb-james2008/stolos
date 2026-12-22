// A run with no project of its own: an empty folder in Stolos's data folder, told to the agent, kept out of the project list.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { systemPrompt } from "../src/run/prompt.ts";
import { boot, request } from "./server-kit.ts";

test("POST /api/sessions without a project makes a run with an empty folder of its own", async () => {
  const { runs, store, server, port } = await boot();
  const headers = { host: "127.0.0.1:" + port, "content-type": "application/json" };
  try {
    const res = await request(port, "POST", "/api/sessions", { headers, body: "{}" });
    assert.equal(res.status, 201);
    const { session } = JSON.parse(res.text) as { session: { id: string; projectId: string; noProject?: true } };
    assert.equal(session.noProject, true);
    const project = store.getProject(session.projectId);
    assert.ok(project?.noProject, "the run has its own folder");
    assert.ok(project.path.startsWith(path.join(store.dir, "no-project") + path.sep), project.path);
    assert.ok(fs.statSync(project.path).isDirectory());
    assert.deepEqual(fs.readdirSync(project.path), [], "the folder is empty");
    const state = JSON.parse((await request(port, "GET", "/api/state", { headers })).text) as { projects: unknown[]; sessions: Array<{ id: string }> };
    assert.equal(state.projects.length, 0, "not in the project list");
    assert.ok(state.sessions.some((s) => s.id === session.id), "but its run is in the list");
  } finally {
    await runs.dispose();
    server.close();
    fs.rmSync(store.dir, { recursive: true, force: true });
  }
});

test("systemPrompt tells a run with no project that his projects can be read and changes go through run_outside", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-noproject-"));
  const vault = path.join(dir, "vault");
  fs.mkdirSync(vault);
  const store = new Store(path.join(dir, "data"));
  store.load();
  try {
    const folder = path.join(store.dir, "no-project", "one");
    fs.mkdirSync(folder, { recursive: true });
    const project = store.addNoProject(folder);
    const system = await systemPrompt({ boxed: true, project, sessionId: "ses_x", store, vaultPath: vault });
    assert.match(system.text, /no project folder/i);
    assert.match(system.text, /projects can be read/i);
    assert.match(system.text, /run_outside/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a run with no project is still there after a restart, and its folder goes with the run", async () => {
  const { runs, store, server, port } = await boot();
  const headers = { host: "127.0.0.1:" + port, "content-type": "application/json" };
  try {
    const res = await request(port, "POST", "/api/sessions", { headers, body: "{}" });
    const { session } = JSON.parse(res.text) as { session: { id: string; projectId: string } };
    const folder = store.getProject(session.projectId)!.path;
    store.saveNow();
    const again = new Store(store.dir);
    again.load();
    assert.ok(again.getSession(session.id)?.noProject, "the run survives a restart");
    assert.equal(again.getProject(session.projectId)?.noProject, true);
    assert.equal(again.listProjects().length, 0);
    assert.equal(again.removeSession(session.id), true);
    assert.ok(!fs.existsSync(folder), "the empty folder is removed with its last run");
    assert.equal(again.getProject(session.projectId), undefined);
  } finally {
    await runs.dispose();
    server.close();
    fs.rmSync(store.dir, { recursive: true, force: true });
  }
});
