// Killed in the middle of a turn: after restart the result lists what changed and Undo brings it all back.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { api, running, sleep, startDaemon, stopDaemon, waitFor } from "./daemon-kit.ts";

test("a killed turn's three files are listed and all come back after restart", { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-undo-"));
  const dataDir = path.join(dir, "data");
  const projectDir = path.join(dir, "workspace");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(projectDir, { recursive: true });
  t.after(() => {
    for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(projectDir, ".gitignore"), ".fake-fx/\nsecret.db\n");
  fs.writeFileSync(path.join(projectDir, "one.js"), "one\n");
  fs.writeFileSync(path.join(projectDir, "two.js"), "two\n");
  fs.writeFileSync(path.join(projectDir, "secret.db"), "rows\n");
  execFileSync("git", ["init", "-q"], { cwd: projectDir });

  let d = await startDaemon(dataDir, dir);
  t.after(() => d.child.kill("SIGKILL"));
  const project = await api<{ project: { id: string } }>(d, "POST", "/api/projects", { path: projectDir });
  const created = await api<{ session: { id: string } }>(d, "POST", "/api/sessions", { projectId: project.project.id });
  const sessionId = created.session.id;
  const script = {
    do: [
      { write: ["one.js", "one changed\n"] },
      { write: ["two.js", "two changed\n"] },
      { sh: "rm secret.db" },
      { hang: true },
    ],
  };
  await api(d, "POST", `/api/sessions/${sessionId}/prompt`, { text: "go " + JSON.stringify(script) });
  await waitFor(
    () =>
      fs.readFileSync(path.join(projectDir, "one.js"), "utf8") === "one changed\n" &&
      fs.readFileSync(path.join(projectDir, "two.js"), "utf8") === "two changed\n" &&
      !fs.existsSync(path.join(projectDir, "secret.db")),
    10_000,
    "the turn's edits and delete",
  );
  await sleep(300); // let the debounced state save write the session
  await stopDaemon(d, true);
  for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}

  d = await startDaemon(dataDir, dir);
  const page = await api<{ events: { type: string; data: any }[] }>(d, "GET", `/api/sessions/${sessionId}/events?limit=1000`);
  const turnId = page.events.find((e) => e.type === "turn.started")!.data.turnId as string;
  const changes = page.events.find((e) => e.type === "changes" && e.data.turnId === turnId);
  assert.ok(changes, "recovery wrote a changes event\n" + JSON.stringify(page.events));
  const files = changes.data.files as { path: string; status: string; kept?: boolean }[];
  assert.deepEqual(files.map((f) => [f.path, f.status]).sort(), [
    ["one.js", "changed"],
    ["secret.db", "deleted"],
    ["two.js", "changed"],
  ]);
  assert.equal(files.find((f) => f.path === "secret.db")?.kept, true);
  const result = page.events.findLast((e) => e.type === "result" && e.data.turnId === turnId)!;
  // The killed turn went on by itself in the same turn and ended with its result.
  assert.ok(page.events.some((e) => e.type === "notice" && e.data.text === "Stolos restarted. Going on where it stopped."));
  assert.equal(result.data.word, "UNCHECKED");
  assert.equal(result.data.undo.ready, true);

  const undone = await api<{ ok: boolean; restored: string[]; kept: unknown[] }>(d, "POST", `/api/sessions/${sessionId}/undo`, { turnId });
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.deepEqual([...undone.restored].sort(), ["one.js", "secret.db", "two.js"]);
  assert.deepEqual(undone.kept, []);
  assert.equal(fs.readFileSync(path.join(projectDir, "one.js"), "utf8"), "one\n");
  assert.equal(fs.readFileSync(path.join(projectDir, "two.js"), "utf8"), "two\n");
  assert.equal(fs.readFileSync(path.join(projectDir, "secret.db"), "utf8"), "rows\n");
  await stopDaemon(d, false);
});

test("a file he changed after Stolos had stopped keeps his change when Undo runs", { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-undo-later-"));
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
  const script = {
    do: [
      { write: ["one.js", "one changed\n"] },
      { write: ["two.js", "two changed\n"] },
      { hang: true },
    ],
  };
  await api(d, "POST", `/api/sessions/${sessionId}/prompt`, { text: "go " + JSON.stringify(script) });
  await waitFor(
    () =>
      fs.readFileSync(path.join(projectDir, "one.js"), "utf8") === "one changed\n" &&
      fs.readFileSync(path.join(projectDir, "two.js"), "utf8") === "two changed\n",
    10_000,
    "the turn's edits",
  );
  await sleep(300); // let the debounced state save write the session
  await stopDaemon(d, true);
  for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}

  // He changes one of the files and adds another after Stolos stopped.
  const later = new Date(Date.now() + 5000);
  for (const [name, text] of [["two.js", "two mine\n"], ["mine.js", "mine\n"]] as const) {
    const file = path.join(projectDir, name);
    fs.writeFileSync(file, text);
    fs.utimesSync(file, later, later);
  }

  d = await startDaemon(dataDir, dir);
  const page = await api<{ events: { type: string; data: any }[] }>(d, "GET", `/api/sessions/${sessionId}/events?limit=1000`);
  const turnId = page.events.find((e) => e.type === "turn.started")!.data.turnId as string;
  const changes = page.events.find((e) => e.type === "changes" && e.data.turnId === turnId);
  assert.ok(changes, "recovery wrote a changes event\n" + JSON.stringify(page.events));
  const files = changes.data.files as { path: string; status: string; note?: string; later?: boolean }[];
  const byPath = new Map(files.map((f) => [f.path, f]));
  assert.deepEqual([...byPath.keys()].sort(), ["mine.js", "one.js", "two.js"]);
  assert.equal(byPath.get("one.js")?.note, undefined);
  for (const name of ["two.js", "mine.js"]) {
    assert.equal(byPath.get(name)?.note, "Changed after Stolos had stopped");
    assert.equal(byPath.get(name)?.later, true);
  }
  const result = page.events.findLast((e) => e.type === "result" && e.data.turnId === turnId)!;
  assert.equal(result.data.undo.ready, true);

  const undone = await api<{ restored: string[]; kept: { path: string; why: string }[] }>(d, "POST", `/api/sessions/${sessionId}/undo`, { turnId });
  assert.deepEqual(undone.restored, ["one.js"]);
  assert.deepEqual(undone.kept.map((k) => k.path).sort(), ["mine.js", "two.js"]);
  assert.equal(fs.readFileSync(path.join(projectDir, "one.js"), "utf8"), "one\n");
  assert.equal(fs.readFileSync(path.join(projectDir, "two.js"), "utf8"), "two mine\n");
  assert.equal(fs.readFileSync(path.join(projectDir, "mine.js"), "utf8"), "mine\n");
  await stopDaemon(d, false);
});
