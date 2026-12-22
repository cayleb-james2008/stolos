// The ChatGPT sign-in, a box that fell behind, and opening a run without starting anything.
import fs from "node:fs";
import path from "node:path";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { listSkills } from "../src/fleet.ts";
import { FxEngine } from "../src/run/engine.ts";
import { fixture, skip } from "./run-harness.ts";

const HOUR = 3600_000;

/** A made-up sign-in file in the test's own folder, holding only an expiry time. */
async function signedIn(t: any, expiresIn: number, renews: boolean) {
  const f = await fixture(t);
  const file = path.join(f.project, ".fake-fx", "home", "chatgpt-auth.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ expires_at_ms: Date.now() + expiresIn }));
  if (renews) fs.writeFileSync(file + ".renews", "");
  process.env.FAKE_LOGIN_FILE = file;
  t.after(() => delete process.env.FAKE_LOGIN_FILE);
  const asked = () => (fs.existsSync(file + ".asked") ? fs.readFileSync(file + ".asked", "utf8").trim().split("\n") : []);
  return { f, asked };
}

const RAN_OUT = "Your ChatGPT sign-in ran out. Sign in again in Settings.";
const EXPIRED = "API access denied · HTTP 401 · AuthError: Your token expired.";

test("a sign-in that is good for long is left alone", { skip }, async (t) => {
  const { f, asked } = await signedIn(t, 24 * HOUR, true);
  await f.go("hello");
  assert.deepEqual(asked(), []);
});

test("a sign-in that ran out is renewed by fx outside the box before the message goes", { skip }, async (t) => {
  const { f, asked } = await signedIn(t, -HOUR, true);
  const { result } = await f.go("hello");
  assert.equal(result.word, "ANSWERED");
  assert.deepEqual(asked(), ["codex"]);
});

test("a sign-in that cannot be renewed ends the turn saying how to fix it", { skip }, async (t) => {
  const { f } = await signedIn(t, -HOUR, false);
  const { result } = await f.go("hello");
  assert.equal(result.word, "STOPPED");
  assert.equal(result.reason, RAN_OUT);
  assert.deepEqual(f.notes("prompt"), []);
});

test("a sign-in that runs out during a turn is renewed and the message sent once more", { skip }, async (t) => {
  const { f, asked } = await signedIn(t, 24 * HOUR, true);
  const { result } = await f.go({ do: [{ refuseOnce: EXPIRED }] });
  assert.equal(result.word, "ANSWERED", result.reason);
  assert.equal(f.notes("prompt").length, 2);
  assert.deepEqual(asked(), ["codex"]);
});

test("a second refusal of the sign-in is not retried again", { skip }, async (t) => {
  const { f } = await signedIn(t, 24 * HOUR, true);
  const { result } = await f.go({ do: [{ refusal: EXPIRED }] });
  assert.equal(result.word, "STOPPED");
  assert.equal(result.reason, RAN_OUT);
  assert.equal(f.notes("prompt").length, 2);
});

test("opening a run and changing its mode start no fx; the first message does", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.attach(f.id);
  await f.runs.setConfig(f.id, "mode", "ask");
  assert.deepEqual(f.notes("session/new"), []);
  await f.runs.setConfig(f.id, "mode", "auto");
  await f.go("hello");
  assert.equal(f.notes("session/new").length, 1);
});

test("a question to him is a card he answers in his own words, and the run needs him", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ door: ["ask_him", { question: "Add or multiply?", choices: ["Add", "Multiply"] }] }] }));
  const ask = await f.until(() => f.of("ask")[0], "card");
  assert.deepEqual([ask.kind, ask.title, ask.freeText, ask.options.map((o: any) => o.label)], ["question", "Add or multiply?", true, ["Add", "Multiply"]]);
  assert.equal(f.store.getSession(f.id)!.status, "attention");
  f.runs.answer(f.id, ask.id, "reply", "Neither, subtract.");
  await f.until(() => f.of("turn.ended")[0], "end");
  assert.equal(f.notes("door")[0].answer, "He answered: Neither, subtract.");
});

test("a question can carry reasons and something to look at; hidden characters and doubles are dropped", { skip }, async (t) => {
  const f = await fixture(t);
  const show = "Both fit.\n\n```ui\n{\"piece\":\"images\",\"items\":[{\"path\":\"a.png\"}]}\n```";
  await f.runs.prompt(f.id, f.script({ do: [{ door: ["ask_him", { question: "Which one\u202e?", show, choices: [{ title: "Wide", text: "more room", pick: true }, "Tall", { title: "Wide" }, { text: "no title" }, 7] }] }] }));
  const ask = await f.until(() => f.of("ask")[0], "card");
  assert.deepEqual([ask.title, ask.detail], ["Which one?", show]);
  assert.deepEqual(ask.options, [
    { id: "Wide", label: "Wide", tone: "plain", text: "more room", pick: true },
    { id: "Tall", label: "Tall", tone: "plain" },
    { id: "7", label: "7", tone: "plain" },
  ]);
  f.runs.answer(f.id, ask.id, "Wide");
  await f.until(() => f.of("turn.ended")[0], "end");
  assert.equal(f.notes("door")[0].answer, "He answered: Wide");
});

test("warm starts fx ahead of the message, which then uses it", { skip }, async (t) => {
  const f = await fixture(t);
  f.runs.warm(f.id);
  f.runs.warm(f.id);
  await f.go("hello");
  assert.equal(f.notes("session/new").length, 1);
});

test("an fx that goes away between turns says nothing", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [{ quitSoon: 200 }] });
  await new Promise((done) => setTimeout(done, 600));
  assert.deepEqual(f.of("notice"), []);
  assert.equal((await f.go("again")).result.word, "ANSWERED");
});

/** What makes a box fall behind is the box's own test; here it just says so, once. */
function fallsBehind(t: TestContext): () => void {
  const real = Object.getOwnPropertyDescriptor(FxEngine.prototype, "stale")!;
  let stale = false;
  Object.defineProperty(FxEngine.prototype, "stale", { configurable: true, get: () => stale && !(stale = false) });
  t.after(() => Object.defineProperty(FxEngine.prototype, "stale", real));
  return () => void (stale = true);
}

test("a box that fell behind is reopened on the same session before the message, silently", { skip }, async (t) => {
  const behind = fallsBehind(t);
  const f = await fixture(t);
  await f.go("hello");
  await f.go("still the same box");
  assert.equal(f.notes("session/resume").length, 0);
  behind();
  await f.go("after it fell behind");
  assert.equal(f.notes("session/resume").length, 1);
  assert.deepEqual(f.of("notice"), []);
});

test("a box that falls behind while the first message waits says nothing about a lost context", { skip }, async (t) => {
  const behind = fallsBehind(t);
  const f = await fixture(t);
  f.put(".fake-fx/lose-session", "");
  behind();
  await f.go("hello");
  assert.equal(f.notes("session/new").length, 2, "it did start over");
  assert.deepEqual(f.of("notice"), []);
  behind();
  await f.go("again");
  assert.match(f.of("notice").map((n: any) => n.text).join(), /could not resume/);
});

test("every result that is not good says why in one sentence", { skip }, async (t) => {
  const f = await fixture(t, { value: "bad" });
  const broken = await f.go({ do: [{ write: ["other.js", "export const x = 1;\n"] }] });
  assert.equal(broken.result.word, "FAILED_BEFORE");
  assert.equal(broken.result.reason, "`npm test` was failing before this change and still fails: 1 of 1 test failed.");
  const fine = await f.go({ do: [] });
  assert.equal(fine.result.reason, undefined);
});

test("a skill description written over several lines is read", (t) => {
  const root = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "skills-"));
  t.after(() => (fs.rmSync(root, { recursive: true, force: true }), delete process.env.FLEET_IDE_SKILLS));
  for (const [name, mark] of [["a", ">"], ["b", "|"], ["c", ">-"]]) {
    fs.mkdirSync(path.join(root, name!));
    fs.writeFileSync(path.join(root, name!, "SKILL.md"), `---\nname: ${name}\ndescription: ${mark}\n  First line\n  second line.\nother: 1\n---\n`);
  }
  process.env.FLEET_IDE_SKILLS = root;
  assert.deepEqual(listSkills().map((s) => s.description), Array(3).fill("First line second line."));
});
