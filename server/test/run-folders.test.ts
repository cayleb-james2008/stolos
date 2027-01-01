// Runs share a folder and none waits for another; each result says who else worked there.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Folders } from "../src/run/folders.ts";
import { fixture, skip, goodEdit, type Fixture } from "./run-harness.ts";

const HOLD = { do: [{ door: ["run_outside", { command: "true", why: "wait here" }] }] };
const of = (f: Fixture, id: string, type: string): any[] => f.events.filter((e) => e.sessionId === id && e.type === type).map((e) => e.data);
/** The line a run gets when it starts beside others. */
const beside = (f: Fixture, id: string) => of(f, id, "notice").map((n) => n.text).filter((text) => text.includes("in this folder too"));

/** A first run that holds the folder on a card until answered. */
async function held(t: any) {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script(HOLD));
  const ask = await f.until(() => f.of("ask")[0], "card");
  const other = async (projectId = f.projectId) => (await f.runs.create(projectId)).session.id;
  const ended = (id: string) => f.until(() => of(f, id, "turn.ended")[0], "end of " + id);
  return { f, ask, other, ended, free: () => f.runs.answer(f.id, ask.id, "no") };
}

test("a second run in the folder starts at once, says who else works there, and neither is undone", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [goodEdit] }));
  const { turnId } = await ended(b);
  const first = f.store.getSession(f.id)!.title;
  assert.equal(of(f, f.id, "turn.ended").length, 0, "the first one still works");
  assert.deepEqual(of(f, b, "ask"), [], "no card");
  assert.deepEqual(beside(f, b), ["\"" + first + "\" works in this folder too, so this result can include its changes."]);
  const result = of(f, b, "result")[0];
  assert.equal(result.word, "VERIFIED");
  assert.deepEqual([result.shared, result.undo.ready, of(f, b, "changes")[0].shared], [[first], false, [first]]);
  free();
  await ended(f.id);
  assert.deepEqual(of(f, f.id, "result")[0].shared, [f.store.getSession(b)!.title]);
  await assert.rejects(f.runs.undo(b, turnId), /at the same time/);
});

test("in a Git project too, a second run works in the folder itself, with what is not committed yet", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  for (const args of [["add", "-A"], ["-c", "user.name=Test", "-c", "user.email=t@local", "commit", "-qm", "base"]]) {
    execFileSync("git", args, { cwd: f.project, env: { PATH: process.env.PATH, HOME: f.root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
  }
  f.put("notes.txt", "not committed yet\n");
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [{ sh: "cp notes.txt seen.txt" }, goodEdit] }));
  await ended(b);
  assert.equal(f.read("seen.txt"), "not committed yet\n");
  assert.match(f.read("value.js"), /part7/);
  assert.equal(beside(f, b).length, 1);
  assert.deepEqual(of(f, b, "worktree.ready"), []);
  free();
  await ended(f.id);
});
test("beside another run, a lost file that Git ignores still comes back, and nothing else", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  f.put(".gitignore", ".fake-fx/\n*.db\n");
  f.put("app.db", "rows\n");
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [{ sh: "rm app.db" }, goodEdit] }));
  const { turnId } = await ended(b);
  assert.equal(of(f, b, "result")[0].undo.ready, true);
  free();
  await ended(f.id);
  await assert.rejects(f.runs.undo(b, turnId, "value.js"), /at the same time/);
  assert.deepEqual((await f.runs.undo(b, turnId)).restored, ["app.db"]);
  assert.equal(f.read("app.db"), "rows\n");
  assert.match(f.read("value.js"), /part7/);
});

test("beside another run, a big file that the other one rewrote is not put back", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  fs.writeFileSync(path.join(f.project, "big.bin"), Buffer.alloc(21 * 1024 * 1024, "o"));
  free();
  await ended(f.id);
  const a = f.script({ do: [{ sleep: 2500 }, goodEdit] });
  const { turnId } = await f.runs.prompt(f.id, a);
  await new Promise((done) => setTimeout(done, 700));
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [{ sh: "head -c 22000000 /dev/zero | tr '\\0' B > big.bin" }] }));
  await f.until(() => of(f, f.id, "turn.ended").length === 2 && of(f, b, "turn.ended").length, "both");
  const result = of(f, f.id, "result")[1];
  assert.deepEqual([result.shared?.length, result.undo.ready], [1, false]);
  await assert.rejects(f.runs.undo(f.id, turnId), /at the same time/);
  assert.equal(fs.readFileSync(path.join(f.project, "big.bin")).subarray(0, 2).toString(), "BB");
});

test("Check now does not forget that another run worked here too", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [{ write: ["b.txt", "from b\n"] }, { write: ["value.js", 'export const value = "good"; // by b\n'] }] }));
  const { turnId } = await ended(b);
  free();
  await ended(f.id);
  await f.runs.check(b);
  const result = of(f, b, "result").at(-1);
  assert.deepEqual([result.shared?.length, result.undo.ready], [1, false]);
  await assert.rejects(f.runs.undo(b, turnId), /at the same time/);
  assert.equal(f.read("b.txt"), "from b\n");
});

test("started just as the first one ends, neither result names the other", { skip }, async (t) => {
  const f = await fixture(t);
  const b = (await f.runs.create(f.projectId)).session.id;
  let second: Promise<unknown> | undefined;
  f.runs.subscribe((e: any) => {
    if (e.sessionId === f.id && e.type === "changes") second ??= f.runs.prompt(b, f.script({ do: [{ write: ["b.txt", "from b\n"] }] }));
  });
  const { turnId } = await f.runs.prompt(f.id, f.script({ do: [goodEdit] }));
  await f.until(() => of(f, f.id, "turn.ended").length && of(f, b, "turn.ended").length, "both");
  await second;
  for (const id of [f.id, b]) assert.deepEqual([of(f, id, "result")[0].shared, of(f, id, "result")[0].undo.ready], [undefined, true]);
  assert.deepEqual(beside(f, b), []);
  assert.deepEqual((await f.runs.undo(f.id, turnId)).restored, ["value.js"]);
  assert.equal(f.read("b.txt"), "from b\n");
});

test("beside another run, a check that broke is reported and not repaired", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  f.put("value.js", 'export const value = "good";\n');
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [{ write: ["value.js", 'export const value = "bad";\n'] }] }));
  await ended(b);
  assert.equal(of(f, b, "result")[0].word, "FAILED");
  assert.equal(f.notes("prompt").filter((n: any) => /check failed/i.test(n.text)).length, 0);
  free();
});

test("only while files are put back does a run wait, and Stop ends the wait", async () => {
  const folders = new Folders();
  const put = await folders.take("/work/app", () => "Undo", undefined, true);
  let came = false;
  const next = folders.take("/work/app/web", () => "Next").then((release) => ((came = true), release));
  const stop = new AbortController();
  const stopped = folders.take("/work/app", () => "Stopped", stop.signal);
  stop.abort();
  assert.equal(await stopped, null);
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(came, false);
  put!();
  const release = await next;
  assert.deepEqual([...release!.others], [], "what was put back was not work beside it");
  release!();
  assert.equal(folders.blocker("/work/app"), null);
});
