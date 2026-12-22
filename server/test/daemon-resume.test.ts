// Killed in the middle of a turn: Stolos comes back and the turn goes on by itself once, then ends like before.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { api, running, sleep, startDaemon, stopDaemon, waitFor } from "./daemon-kit.ts";
import { Store } from "../src/store.ts";
import { Snapshots } from "../src/snapshots.ts";
import { Events } from "../src/run/events.ts";
import { recover } from "../src/run/recover.ts";
import { fixture, skip } from "./run-harness.ts";

const LINE = "Stolos restarted. Going on where it stopped.";

type Ev = { type: string; data: any };

async function open(t: { after: (fn: () => unknown) => void }, prefix: string, files: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const dataDir = path.join(dir, "data");
  const projectDir = path.join(dir, "workspace");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(projectDir, { recursive: true });
  t.after(() => {
    for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(projectDir, ".gitignore"), ".fake-fx/\n");
  for (const [name, text] of Object.entries({ "one.js": "one\n", ...files })) fs.writeFileSync(path.join(projectDir, name), text);
  execFileSync("git", ["init", "-q"], { cwd: projectDir });
  let d = await startDaemon(dataDir, dir);
  t.after(() => d.child.kill("SIGKILL"));
  const project = await api<{ project: { id: string } }>(d, "POST", "/api/projects", { path: projectDir });
  const created = await api<{ session: { id: string } }>(d, "POST", "/api/sessions", { projectId: project.project.id });
  const id = created.session.id;
  const events = async (): Promise<Ev[]> => (await api<{ events: Ev[] }>(d, "GET", `/api/sessions/${id}/events?limit=1000`)).events;
  const behave = (list: unknown[]) => {
    fs.mkdirSync(path.join(projectDir, ".fake-fx"), { recursive: true });
    fs.writeFileSync(path.join(projectDir, ".fake-fx", "behave.json"), JSON.stringify(list));
  };
  const kill = async () => {
    await sleep(300);
    await stopDaemon(d, true);
    for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}
  };
  return { dir, dataDir, projectDir, id, events, behave, kill, daemon: () => d, restart: async (d2: Awaited<ReturnType<typeof startDaemon>>) => (d = d2) };
}

const prompts = (projectDir: string) => {
  try {
    return fs.readFileSync(path.join(projectDir, ".fake-fx", "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((n) => n.kind === "prompt");
  } catch {
    return [];
  }
};

test("a killed turn goes on by itself in the same turn, lists all files and Undo takes all back", { timeout: 30_000 }, async (t) => {
  const x = await open(t, "fleet-resume-");
  const { dataDir, dir, projectDir, id } = x;
  x.behave([{ match: "Stolos restarted", do: [{ write: ["two.js", "two changed\n"] }, { say: "Done." }] }]);
  const first = { do: [{ write: ["one.js", "one changed\n"] }, { hang: true }] };
  await api(x.daemon(), "POST", `/api/sessions/${id}/prompt`, { text: "go " + JSON.stringify(first) });
  await waitFor(() => fs.readFileSync(path.join(projectDir, "one.js"), "utf8") === "one changed\n", 10_000, "the first edit");
  await x.kill();

  x.restart(await startDaemon(dataDir, dir));
  const events = await x.events();
  assert.equal(events.filter((e) => e.type === "user.message").length, 1, "no new message from him");
  assert.equal(events.filter((e) => e.type === "turn.started").length, 1, "same turn");
  assert.ok(events.some((e) => e.type === "notice" && e.data.text === LINE), "the chat line is there");
  const turnId = events.find((e) => e.type === "turn.started")!.data.turnId as string;
  const changes = events.find((e) => e.type === "changes" && e.data.turnId === turnId);
  assert.deepEqual((changes!.data.files as { path: string }[]).map((f) => f.path).sort(), ["one.js", "two.js"]);
  const result = events.findLast((e) => e.type === "result" && e.data.turnId === turnId)!;
  assert.notEqual(result.data.word, "STOPPED");
  assert.equal(result.data.undo.ready, true);
  assert.equal(events.findLast((e) => e.type === "turn.ended")?.data.turnId, turnId);

  const last = prompts(projectDir).at(-1);
  const told = (last.blocks as string[]).join("\n");
  assert.match(told, /do not repeat/);
  assert.match(told, /go \{/, "words the engine never had go along");

  const undone = await api<{ restored: string[] }>(x.daemon(), "POST", `/api/sessions/${id}/undo`, { turnId });
  assert.ok(undone.restored.includes("one.js"));
  assert.equal(fs.readFileSync(path.join(projectDir, "one.js"), "utf8"), "one\n");
  assert.equal(fs.existsSync(path.join(projectDir, "two.js")), false);
  await stopDaemon(x.daemon(), false);
});

test("when Stolos dies again in the same turn, the turn ends like before and does not loop", { timeout: 30_000 }, async (t) => {
  const x = await open(t, "fleet-resume-twice-");
  const { dataDir, dir, projectDir, id } = x;
  await api(x.daemon(), "POST", `/api/sessions/${id}/prompt`, { text: "go " + JSON.stringify({ do: [{ write: ["one.js", "one changed\n"] }, { hang: true }] }) });
  await waitFor(() => fs.readFileSync(path.join(projectDir, "one.js"), "utf8") === "one changed\n", 10_000, "the edit");
  await x.kill();

  x.behave([{ match: "Stolos restarted", do: [{ write: ["two.js", "two changed\n"] }, { hang: true }] }]);
  x.restart(await startDaemon(dataDir, dir, { waitRecovered: false }));
  await waitFor(() => fs.existsSync(path.join(projectDir, "two.js")), 10_000, "the resumed edit");
  await sleep(200);
  await x.kill();

  x.restart(await startDaemon(dataDir, dir));
  const events = await x.events();
  const result = events.findLast((e) => e.type === "result")!;
  assert.equal(result.data.word, "STOPPED");
  assert.match(result.data.reason, /restarted before this finished/);
  assert.equal(events.filter((e) => e.type === "notice" && e.data.text === LINE).length, 1, "it went on only once");
  assert.equal(prompts(projectDir).length, 2, "the initial prompt and the one resumed prompt");
  await stopDaemon(x.daemon(), false);
});

test("not after Stop", { timeout: 30_000 }, async (t) => {
  const x = await open(t, "fleet-resume-stop-");
  const { dataDir, dir, projectDir, id } = x;
  fs.mkdirSync(path.join(projectDir, ".fake-fx"), { recursive: true });
  fs.writeFileSync(path.join(projectDir, ".fake-fx", "ignore-cancel"), "");
  await api(x.daemon(), "POST", `/api/sessions/${id}/prompt`, { text: "go " + JSON.stringify({ do: [{ write: ["one.js", "one changed\n"] }, { hang: true }] }) });
  await waitFor(() => fs.readFileSync(path.join(projectDir, "one.js"), "utf8") === "one changed\n", 10_000, "the edit");
  await api(x.daemon(), "POST", `/api/sessions/${id}/cancel`, {});
  await sleep(100);
  await x.kill();

  x.restart(await startDaemon(dataDir, dir));
  const events = await x.events();
  assert.ok(!events.some((e) => e.type === "notice" && e.data.text === LINE));
  assert.equal(events.findLast((e) => e.type === "result")?.data.word, "STOPPED");
  assert.equal(prompts(projectDir).length, 1, "no resumed prompt");
  await stopDaemon(x.daemon(), false);
});

test("not when the last sign of life is more than 12 hours old", { timeout: 30_000 }, async (t) => {
  const x = await open(t, "fleet-resume-old-");
  const { dataDir, dir, projectDir, id } = x;
  await api(x.daemon(), "POST", `/api/sessions/${id}/prompt`, { text: "go " + JSON.stringify({ do: [{ write: ["one.js", "one changed\n"] }, { hang: true }] }) });
  await waitFor(() => fs.readFileSync(path.join(projectDir, "one.js"), "utf8") === "one changed\n", 10_000, "the edit");
  await x.kill();

  const old = Date.now() - 13 * 60 * 60 * 1000;
  const logFile = path.join(dataDir, "sessions", id + ".jsonl");
  const lines = fs.readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  fs.writeFileSync(logFile, lines.map((l) => JSON.stringify({ ...l, at: old })).join("\n") + "\n");
  fs.writeFileSync(path.join(dataDir, "alive"), String(old));

  x.restart(await startDaemon(dataDir, dir));
  const events = await x.events();
  assert.ok(!events.some((e) => e.type === "notice" && e.data.text === LINE));
  assert.equal(events.findLast((e) => e.type === "result")?.data.word, "STOPPED");
  assert.equal(prompts(projectDir).length, 1, "no resumed prompt");
  await stopDaemon(x.daemon(), false);
});

test("a card that waited for him is asked again", { timeout: 30_000 }, async (t) => {
  const x = await open(t, "fleet-resume-card-");
  const { dataDir, dir, id } = x;
  const card = { door: ["run_outside", { command: "true", why: "w" }] };
  await api(x.daemon(), "POST", `/api/sessions/${id}/prompt`, { text: "go " + JSON.stringify({ do: [card] }) });
  await waitFor(async () => (await x.events()).some((e) => e.type === "ask"), 10_000, "the card");
  await x.kill();

  x.behave([{ match: "Stolos restarted", do: [card] }]);
  x.restart(await startDaemon(dataDir, dir, { waitRecovered: false }));
  await waitFor(async () => {
    const events = await x.events();
    const asks = events.filter((e) => e.type === "ask");
    return asks.length === 2 && events.some((e) => e.type === "ask.done" && e.data.choice === null);
  }, 10_000, "the card asked again");
  const events = await x.events();
  assert.equal(events.filter((e) => e.type === "ask")[0].data.id !== events.filter((e) => e.type === "ask")[1].data.id, true);
  const ask = events.filter((e) => e.type === "ask").at(-1)!;
  await api(x.daemon(), "POST", `/api/sessions/${id}/answer`, { id: ask.data.id, choice: "no" });
  await waitFor(async () => (await x.events()).some((e) => e.type === "turn.ended"), 10_000, "the turn end");
  await stopDaemon(x.daemon(), false);
});

test("not for practice runs", { skip }, async (t) => {
  const f = await fixture(t);
  const { tree } = await f.runs.snapshots.take(f.project);
  const now = Date.now();
  const sid = "ses_practice";
  f.store.addSession({ id: sid, projectId: f.projectId, fxSessionId: null, title: "Practice", createdAt: now, updatedAt: now, status: "running", turns: 1, hidden: true, practice: { rules: [], memoryOf: f.projectId, hide: [] } });
  f.runs.events.emit(sid, "user.message", { text: "x", turnId: "t1" });
  f.runs.events.emit(sid, "turn.started", { turnId: "t1", at: now });
  f.runs.events.emit(sid, "turn.snapshot", { turnId: "t1", start: tree });
  f.store.saveNow();
  // Directly, so clearPractice does not remove the hidden run before recovery sees it.
  const store = new Store(f.data);
  store.load();
  const events = new Events(store);
  const resumes = await recover(store, events, new Snapshots(store.dir), () => []);
  const log = store.readEvents(sid, 0);
  assert.deepEqual(resumes, []);
  assert.equal(log.findLast((e) => e.type === "result")?.data.word, "STOPPED");
  assert.ok(!log.some((e) => e.type === "turn.resumed"));
});
