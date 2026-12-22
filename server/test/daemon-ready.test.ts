// The app answers at once while a slow recovery runs; the run shows as working and a message waits for it.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { api, running, startDaemon, stopDaemon, waitFor } from "./daemon-kit.ts";

test("with a recovery that takes 5 seconds, health answers in under one and a message waits", { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ready-"));
  const dataDir = path.join(dir, "data");
  const projectDir = path.join(dir, "workspace");
  const binDir = path.join(dir, "bin");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(binDir, { recursive: true });
  t.after(() => {
    for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(projectDir, "one.js"), "one\n");
  execFileSync("git", ["init", "-q"], { cwd: projectDir });

  let d = await startDaemon(dataDir, dir);
  t.after(() => d.child.kill("SIGKILL"));
  const project = await api<{ project: { id: string } }>(d, "POST", "/api/projects", { path: projectDir });
  const created = await api<{ session: { id: string } }>(d, "POST", "/api/sessions", { projectId: project.project.id });
  const sessionId = created.session.id;
  // Stop first, so this killed turn does not go on by itself: the test is about slow recovery.
  fs.mkdirSync(path.join(projectDir, ".fake-fx"), { recursive: true });
  fs.writeFileSync(path.join(projectDir, ".fake-fx", "ignore-cancel"), "");
  const script = { do: [{ write: ["one.js", "one changed\n"] }, { hang: true }] };
  await api(d, "POST", `/api/sessions/${sessionId}/prompt`, { text: "go " + JSON.stringify(script) });
  await waitFor(() => fs.readFileSync(path.join(projectDir, "one.js"), "utf8") === "one changed\n", 10_000, "the turn's edit");
  await api(d, "POST", `/api/sessions/${sessionId}/cancel`, {});
  // Let the debounced state save write the running status.
  await new Promise((resolve) => setTimeout(resolve, 300));
  await stopDaemon(d, true);
  for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}

  // A git wrapper that sleeps 5 seconds on its first call makes the recovery take that long.
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const lock = path.join(dir, "slow-git.lock");
  const wrapper = path.join(binDir, "git");
  fs.writeFileSync(wrapper, `#!/bin/sh\nif mkdir ${JSON.stringify(lock)} 2>/dev/null; then sleep 5; fi\nexec ${JSON.stringify(realGit)} "$@"\n`, { mode: 0o755 });
  const slowPath = binDir + ":" + (process.env.PATH || "").split(":").filter((p) => !p.endsWith("/.local/bin")).join(":");

  const started = Date.now();
  d = await startDaemon(dataDir, dir, { env: { PATH: slowPath }, waitRecovered: false });
  const healthMs = Date.now() - started;
  assert.ok(healthMs < 1000, "/api/health must answer in under one second, took " + healthMs + " ms");

  // Recovery is still running: the run shows as working.
  const state = await api<{ sessions: { id: string; status: string }[] }>(d, "GET", "/api/state");
  assert.equal(state.sessions.find((s) => s.id === sessionId)?.status, "running");

  // A message sent now waits for the recovery to finish.
  let answered = false;
  const reply = api(d, "POST", `/api/sessions/${sessionId}/prompt`, { text: "hello" }).then((res) => {
    answered = true;
    return res;
  });
  await new Promise((resolve) => setTimeout(resolve, 800));
  assert.equal(answered, false, "a message sent during recovery must wait");
  await reply;
  assert.ok(Date.now() - started >= 4000, "the message went in only after recovery");

  // Recovery wrote the result of the killed turn and set the run back to idle.
  await waitFor(async () => {
    const page = await api<{ events: { type: string; data: any }[] }>(d, "GET", `/api/sessions/${sessionId}/events?limit=1000`);
    return page.events.some((e) => e.type === "result" && e.data.word === "STOPPED");
  }, 5_000, "the recovered result");
  await stopDaemon(d, false);
});
