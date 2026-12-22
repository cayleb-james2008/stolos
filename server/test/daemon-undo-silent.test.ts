// A long silent command: after a kill the heartbeat tells the agent's work from a file he changed himself.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { api, running, startDaemon, stopDaemon, waitFor } from "./daemon-kit.ts";

test("an edit made during a silent command is still the agent's", { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-undo-silent-"));
  const dataDir = path.join(dir, "data");
  const projectDir = path.join(dir, "workspace");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(projectDir, { recursive: true });
  t.after(() => {
    for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(projectDir, ".gitignore"), ".fake-fx/\n");
  fs.writeFileSync(path.join(projectDir, "one.js"), "one\n");
  fs.writeFileSync(path.join(projectDir, "two.js"), "two\n");
  execFileSync("git", ["init", "-q"], { cwd: projectDir });

  let d = await startDaemon(dataDir, dir);
  t.after(() => d.child.kill("SIGKILL"));
  const project = await api<{ project: { id: string } }>(d, "POST", "/api/projects", { path: projectDir });
  const created = await api<{ session: { id: string } }>(d, "POST", "/api/sessions", { projectId: project.project.id });
  const sessionId = created.session.id;
  // No event is written while this sleeps; the only sign of life is the heartbeat.
  const script = { do: [{ sh: "sleep 1; echo changed > one.js; sleep 8" }] };
  await api(d, "POST", `/api/sessions/${sessionId}/prompt`, { text: "go " + JSON.stringify(script) });
  await waitFor(() => fs.readFileSync(path.join(projectDir, "one.js"), "utf8") === "changed\n", 10_000, "the silent edit");
  await new Promise((resolve) => setTimeout(resolve, 2500));
  await stopDaemon(d, true);
  for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}

  // He changes a file after Stolos stopped.
  const later = new Date(Date.now() + 5000);
  fs.writeFileSync(path.join(projectDir, "two.js"), "two mine\n");
  fs.utimesSync(path.join(projectDir, "two.js"), later, later);

  d = await startDaemon(dataDir, dir);
  const page = await api<{ events: { type: string; data: any }[] }>(d, "GET", `/api/sessions/${sessionId}/events?limit=1000`);
  const turnId = page.events.find((e) => e.type === "turn.started")!.data.turnId as string;
  const changes = page.events.find((e) => e.type === "changes" && e.data.turnId === turnId);
  const files = changes!.data.files as { path: string; note?: string; later?: boolean }[];
  const byPath = new Map(files.map((f) => [f.path, f]));
  assert.equal(byPath.get("one.js")?.note, undefined, "the agent's edit during the silent command is its own");
  assert.equal(byPath.get("one.js")?.later, undefined);
  assert.equal(byPath.get("two.js")?.note, "Changed after Stolos had stopped");
  assert.equal(byPath.get("two.js")?.later, true);

  const undone = await api<{ restored: string[]; kept: { path: string; why: string }[] }>(d, "POST", `/api/sessions/${sessionId}/undo`, { turnId });
  assert.deepEqual(undone.restored, ["one.js"]);
  assert.deepEqual(undone.kept.map((k) => k.path), ["two.js"]);
  assert.equal(fs.readFileSync(path.join(projectDir, "one.js"), "utf8"), "one\n");
  assert.equal(fs.readFileSync(path.join(projectDir, "two.js"), "utf8"), "two mine\n");
  await stopDaemon(d, false);
});
