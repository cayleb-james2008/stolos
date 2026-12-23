import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { api, startDaemon, stopDaemon, waitFor, type Daemon } from "./daemon-kit.ts";

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function isAlive(pid: number): boolean {
  try {
    const stat = fs.readFileSync("/proc/" + pid + "/stat", "utf8");
    const state = stat.slice(stat.lastIndexOf(")") + 2, stat.lastIndexOf(")") + 3);
    return state !== "Z" && state !== "X";
  } catch {
    return false;
  }
}

async function startInBackground(d: Daemon, folder: string): Promise<{ pid: number; sessionId: string }> {
  const { project } = await api<{ project: { id: string } }>(d, "POST", "/api/projects", { path: folder });
  const { session } = await api<{ session: { id: string } }>(d, "POST", "/api/sessions", { projectId: project.id });
  await api(d, "POST", `/api/sessions/${session.id}/config`, { configId: "mode", value: "full-access" });
  const pidFile = path.join(folder, "child.pid");
  const script = JSON.stringify({ do: [{ sh: `setsid sleep 300 </dev/null >/dev/null 2>&1 & echo $! > ${pidFile}` }] });
  await api(d, "POST", `/api/sessions/${session.id}/prompt`, { text: "go " + script });
  await waitFor(async () => {
    const now = await api<{ session: { status: string } }>(d, "GET", `/api/sessions/${session.id}`);
    return now.session.status === "idle";
  }, 10_000, "turn end");
  await waitFor(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, "utf8").trim().length > 0, 3000, "child pid file");
  const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
  assert.ok(pid > 0 && isAlive(pid), "the background program is running");
  return { pid, sessionId: session.id };
}

/** A program that this run did not start: a test of its own, with no run name in its environment. */
function bystander(): number {
  const env = { ...process.env };
  delete env.STOLOS_RUN_ID;
  const p = spawn("setsid", ["sleep", "300"], { stdio: "ignore", env });
  assert.ok(p.pid && p.pid > 0);
  return p.pid;
}

test("a program started in Whole computer ends when the run is removed", async () => {
  const dir = tempDir("fleet-whole-");
  const folder = path.join(dir, "project");
  fs.mkdirSync(folder, { recursive: true });
  const d = await startDaemon(path.join(dir, "data"), dir);
  const other = bystander();
  let pid = 0;
  let sessionId = "";
  try {
    ({ pid, sessionId } = await startInBackground(d, folder));
    await api(d, "POST", `/api/sessions/${sessionId}/remove`, {});
    await waitFor(() => !isAlive(pid), 3000, "background program ended with its run");
    assert.equal(isAlive(other), true, "a program the run did not start must stay");
  } finally {
    for (const p of [pid, other]) {
      try {
        process.kill(p, "SIGKILL");
      } catch {
        // already gone
      }
    }
    await stopDaemon(d, false);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a program started in Whole computer ends when Stolos stops", async () => {
  const dir = tempDir("fleet-whole-");
  const folder = path.join(dir, "project");
  fs.mkdirSync(folder, { recursive: true });
  const d = await startDaemon(path.join(dir, "data"), dir);
  const other = bystander();
  let pid = 0;
  try {
    ({ pid } = await startInBackground(d, folder));
    await stopDaemon(d, false);
    await waitFor(() => !isAlive(pid), 3000, "background program ended with Stolos");
    assert.equal(isAlive(other), true, "a program the run did not start must stay");
  } finally {
    for (const p of [pid, other]) {
      try {
        process.kill(p, "SIGKILL");
      } catch {
        // already gone
      }
    }
    await stopDaemon(d, true).catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
