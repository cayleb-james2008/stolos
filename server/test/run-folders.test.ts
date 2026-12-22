// One run at a time works in a folder, unless he lets two.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip, goodEdit, type Fixture } from "./run-harness.ts";

const HOLD = { do: [{ door: ["run_outside", { command: "true", why: "wait here" }] }] };
const of = (f: Fixture, id: string, type: string): any[] => f.events.filter((e) => e.sessionId === id && e.type === type).map((e) => e.data);
/** The card of a run that waits for its folder. */
const waits = (f: Fixture, id: string) => of(f, id, "ask").filter((a) => a.options.some((o: any) => o.id === "now"));

/** A first run that holds the folder on a card until answered. */
async function held(t: any) {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script(HOLD));
  const ask = await f.until(() => f.of("ask")[0], "card");
  const other = async (projectId = f.projectId) => (await f.runs.create(projectId)).session.id;
  const ended = (id: string) => f.until(() => of(f, id, "turn.ended")[0], "end of " + id);
  return { f, ask, other, ended, free: () => f.runs.answer(f.id, ask.id, "no") };
}

test("a second run in the folder waits, says for whom, and starts by itself", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [goodEdit] }));
  assert.equal(of(f, b, "turn.started").length, 1);
  const card = await f.until(() => waits(f, b)[0], "card");
  assert.match(card.title, /^".+" has this folder and needs your answer$/);
  await new Promise((done) => setTimeout(done, 300));
  assert.deepEqual(of(f, b, "tool.call"), []);
  free();
  await ended(b);
  assert.deepEqual(of(f, b, "ask.done"), [{ id: card.id, choice: null, by: "stolos" }]);
  assert.equal(of(f, b, "result")[0].word, "VERIFIED");
  assert.deepEqual(of(f, f.id, "changes"), []);
});

test("he starts it anyway: both work, both results name the other, and neither is undone", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [goodEdit] }));
  const card = await f.until(() => waits(f, b)[0], "card");
  f.runs.answer(b, card.id, "now");
  const { turnId } = await ended(b);
  const first = f.store.getSession(f.id)!.title;
  assert.equal(of(f, f.id, "turn.ended").length, 0);
  const result = of(f, b, "result")[0];
  assert.equal(result.word, "VERIFIED");
  assert.deepEqual([result.shared, result.undo.ready, of(f, b, "changes")[0].shared], [[first], false, [first]]);
  // A third one still waits for the first.
  const c = await other();
  await f.runs.prompt(c, "hello");
  await f.until(() => waits(f, c)[0], "card");
  free();
  await ended(f.id);
  assert.deepEqual(of(f, f.id, "result")[0].shared, [f.store.getSession(b)!.title]);
  await ended(c);
  assert.equal(of(f, c, "result")[0].shared, undefined);
  await assert.rejects(f.runs.undo(b, turnId), /at the same time/);
});

test("beside another run, a lost file that Git ignores still comes back, and nothing else", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  f.put(".gitignore", ".fake-fx/\n*.db\n");
  f.put("app.db", "rows\n");
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [{ sh: "rm app.db" }, goodEdit] }));
  f.runs.answer(b, (await f.until(() => waits(f, b)[0], "card")).id, "now");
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
  f.runs.answer(b, (await f.until(() => waits(f, b)[0], "card")).id, "now");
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
  f.runs.answer(b, (await f.until(() => waits(f, b)[0], "card")).id, "now");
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
  f.runs.subscribe((e: any) => {
    if (e.sessionId === f.id && e.type === "changes") f.runs.answer(b, waits(f, b)[0].id, "now");
  });
  const { turnId } = await f.runs.prompt(f.id, f.script({ do: [{ sleep: 1500 }, goodEdit] }));
  await new Promise((done) => setTimeout(done, 300));
  await f.runs.prompt(b, f.script({ do: [{ write: ["b.txt", "from b\n"] }] }));
  await f.until(() => of(f, f.id, "turn.ended").length && of(f, b, "turn.ended").length, "both");
  for (const id of [f.id, b]) assert.deepEqual([of(f, id, "result")[0].shared, of(f, id, "result")[0].undo.ready], [undefined, true]);
  assert.deepEqual((await f.runs.undo(f.id, turnId)).restored, ["value.js"]);
  assert.equal(f.read("b.txt"), "from b\n");
});

test("beside another run, a check that broke is reported and not repaired", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  f.put("value.js", 'export const value = "good";\n');
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [{ write: ["value.js", 'export const value = "bad";\n'] }] }));
  f.runs.answer(b, (await f.until(() => waits(f, b)[0], "card")).id, "now");
  await ended(b);
  assert.equal(of(f, b, "result")[0].word, "FAILED");
  assert.equal(f.notes("prompt").filter((n: any) => /check failed/i.test(n.text)).length, 0);
  free();
});

test("Stop while waiting ends the turn at once and touches nothing", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [goodEdit] }));
  f.runs.cancel(b);
  assert.equal((await ended(b)).stopReason, "cancelled");
  assert.equal(of(f, b, "result")[0].word, "STOPPED");
  assert.deepEqual(of(f, b, "tool.call"), []);
  assert.equal(of(f, f.id, "turn.ended").length, 0);
  free();
});

test("a holder that is closed or whose fx dies gives the folder back", { skip }, async (t) => {
  const { f, other, ended } = await held(t);
  const b = await other();
  await f.runs.prompt(b, f.script({ do: [{ exit: true }] }));
  const c = await other();
  await f.runs.prompt(c, "hello");
  await f.runs.close(f.id);
  await ended(b);
  await ended(c);
  assert.equal(of(f, c, "result")[0].word, "ANSWERED");
});

test("removing a waiting run leaves the line to the next one", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  const b = await other();
  await f.runs.prompt(b, "hello");
  const c = await other();
  await f.runs.prompt(c, "hello");
  await f.runs.remove(b);
  free();
  await ended(c);
});

test("Check now and Undo are refused while another run has the folder", { skip }, async (t) => {
  const f = await fixture(t);
  const first = await f.go({ do: [goodEdit] });
  const b = (await f.runs.create(f.projectId)).session.id;
  await f.runs.prompt(b, f.script(HOLD));
  const ask = await f.until(() => of(f, b, "ask")[0], "card");
  await assert.rejects(f.runs.undo(f.id, first.turnId), /is working in this folder\. Try again/);
  await assert.rejects(f.runs.check(f.id), /is working in this folder/);
  f.runs.answer(b, ask.id, "no");
  await f.until(() => of(f, b, "turn.ended")[0], "end");
  assert.equal((await f.runs.undo(f.id, first.turnId)).ok, true);
});

test("a folder inside another counts as the same one, and three keep their order", { skip }, async (t) => {
  const { f, other, ended, free } = await held(t);
  const inner = path.join(f.project, "inner");
  fs.mkdirSync(inner);
  const nested = f.store.addProject(inner);
  const b = await other(nested.id);
  await f.runs.prompt(b, "hello");
  const c = await other();
  await f.runs.prompt(c, "hello");
  const d = await other(nested.id);
  await f.runs.prompt(d, "hello");
  await f.until(() => waits(f, d).length, "card");
  assert.equal(waits(f, b).length, 1);
  free();
  await Promise.all([ended(b), ended(c), ended(d)]);
  const order = f.events.filter((e) => e.type === "result" && [b, c, d].includes(e.sessionId!)).map((e) => e.sessionId);
  assert.deepEqual(order, [b, c, d]);
});
