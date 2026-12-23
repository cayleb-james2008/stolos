// Idle practice: fading lessons are tried again on their saved job, the day's spend is capped, and a refused
// free call waits quietly until tomorrow with no error for him.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fixture, skip } from "./run-harness.ts";
import { Practice } from "../src/practice/practice.ts";
import type { Rule } from "../src/practice/learned.ts";
import { MUST, right, RULE, WITH_RULE, WITHOUT, wrong } from "./practice-kit.ts";

const slow = { skip, timeout: 180_000 };
const JUDGE = { match: "What has to be true", do: [{ judge: ["date.js", "31.12.2026"] }] };
const REFUSAL = "API request failed · HTTP 402 · FreeUsageLimitError: OpenCode Go: the free usage limit is used up. It resets at 21:06 on Monday 21 December.";

/** A project with one fading lesson (weight 1) and its saved real job. */
async function fading(t: Parameters<typeof fixture>[0]) {
  const realHome = process.env.HOME;
  const f = await fixture(t);
  const home = path.join(f.root, "home");
  fs.mkdirSync(home);
  process.env.HOME = home;
  t.after(() => void (process.env.HOME = realHome));
  const behave = (list: unknown[]) => f.put(".fake-fx/behave.json", JSON.stringify(list));
  behave([]);
  f.put("date.js", 'export const date = "";\n');
  f.store.updateSession(f.id, { connection: "opencode-go", model: "m-free" });
  const tree = (await f.runs.snapshots.take(f.project)).tree;
  const now = Date.now();
  const rule: Rule = {
    id: "rule_fade", text: RULE, projectId: f.projectId,
    from: { projectId: f.projectId, sessionId: f.id, title: "please format the date", asked: "please format the date", said: "no, write it like 31.12.2026" },
    right: { with: [2, 2], without: [0, 2] }, at: now, model: "m-free", weight: 1, usedAt: now,
  };
  f.runs.learned.add(rule);
  f.runs.learned.exams.save({ ruleId: rule.id, projectId: f.projectId, message: "please format the date", tree, must: MUST, at: now });
  const practise = (runs = f.runs, idleMs = 100) => {
    const practice = new Practice(runs, { idleMs });
    t.after(() => practice.close());
    return practice;
  };
  return { ...f, behave, practise, rule };
}

test("a fading lesson that still helps is tried on its saved job and kept", slow, async (t) => {
  const f = await fading(t);
  f.behave([JUDGE, WITH_RULE, WITHOUT]);
  const practice = f.practise();
  await f.until(() => f.runs.learned.find(f.rule.id)?.weight === 2 && !practice.state().practising && practice.state().last, "the fading retest", 120_000);
  const after = f.runs.learned.find(f.rule.id)!;
  assert.equal(after.staleFor, undefined);
  assert.deepEqual(practice.state().last, { at: practice.state().last!.at, line: "Practised “" + RULE + "”: kept the lesson." });
  assert.equal(f.runs.learned.today().sessions, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.data, "learned.json"), "utf8")).last.line, practice.state().last!.line);
});

test("a fading lesson that no longer helps is tried on its saved job and dropped", slow, async (t) => {
  const f = await fading(t);
  f.behave([JUDGE, { match: "format the date", told: RULE, do: [wrong] }, { match: "format the date", do: [right] }]);
  const practice = f.practise();
  await f.until(() => !f.runs.learned.find(f.rule.id) && !practice.state().practising && practice.state().last, "the fading drop", 120_000);
  const gone = f.runs.learned.retired()[0]!;
  assert.equal(gone.how, "dropped");
  assert.match(gone.reason, /right without it and wrong with it/);
  assert.equal(practice.state().last!.line, "Practised “" + RULE + "”: dropped the lesson.");
});

for (const [name, spend] of [
  ["three requests today", (f: Awaited<ReturnType<typeof fading>>) => { for (let i = 0; i < 3; i++) f.runs.learned.spend(); }],
  ["the day's token limit", (f: Awaited<ReturnType<typeof fading>>) => f.runs.learned.addTokens(300_000)],
] as const) {
  test("practice leaves the fading lesson alone after " + name, slow, async (t) => {
    const f = await fading(t);
    f.behave([JUDGE, WITH_RULE, WITHOUT]);
    spend(f);
    const practice = f.practise();
    await new Promise((done) => setTimeout(done, 700));
    assert.equal(practice.state().practising, null);
    assert.equal(f.runs.learned.find(f.rule.id)?.weight, 1);
    assert.equal(practice.state().last, null);
    assert.deepEqual(f.notes("prompt"), []);
  });
}

test("a message from him stops the fading retest at once and cleans up", slow, async (t) => {
  const f = await fading(t);
  f.behave([{ match: "format the date", do: [{ say: "thinking" }, { hang: true }] }]);
  const copies = () => {
    try {
      return fs.readdirSync(path.join(f.data, "copies"));
    } catch {
      return [];
    }
  };
  const practice = f.practise(f.runs, 2000);
  await f.until(() => practice.state().practising && copies().length > 0, "the fading retest to run", 60_000);
  const started = Date.now();
  f.runs.warm(f.id);
  await f.until(() => !practice.state().practising && copies().length === 0, "the clean-up", 10_000);
  assert.ok(Date.now() - started < 5000, "stopped in " + (Date.now() - started) + " ms");
  assert.equal(f.runs.learned.find(f.rule.id)?.weight, 1, "stopping it uses up no try and changes nothing");
  assert.equal(practice.state().last, null);
});

test("a stale lesson on a paid model waits and is not tried on a free one", slow, async (t) => {
  const f = await fading(t);
  const rule = f.runs.learned.find(f.rule.id)!;
  rule.staleFor = { connection: "openrouter", model: "paid/one" };
  Object.defineProperty(f.runs, "connections", {
    value: { list: async () => [{ id: "openrouter", state: "ready", models: [{ id: "free/one:free", free: true }], usage: [] }] },
  });
  f.behave([JUDGE, WITH_RULE, WITHOUT]);
  const practice = f.practise();
  await new Promise((done) => setTimeout(done, 700));
  assert.equal(practice.state().practising, null);
  assert.deepEqual(f.runs.learned.find(f.rule.id)?.staleFor, { connection: "openrouter", model: "paid/one" });
  assert.equal(f.runs.learned.find(f.rule.id)?.weight, 1);
  assert.equal(f.runs.learned.today().sessions, 0);
  assert.equal(practice.state().last, null);
});

test("a fading lesson on a paid model is tried on a connected free model", slow, async (t) => {
  const f = await fading(t);
  f.store.updateSession(f.id, { connection: "opencode-go", model: "paid-model" });
  Object.defineProperty(f.runs, "connections", {
    value: { list: async () => [{ id: "opencode-go", state: "ready", models: [{ id: "free-one-free", free: true }], usage: [] }] },
  });
  const models: string[] = [];
  const emit = f.runs.events.emit.bind(f.runs.events);
  f.runs.events.emit = (id, type, data) => {
    const rec = id ? f.store.getSession(id) : undefined;
    if (type === "user.message" && rec?.practice && !rec.practice.bare) models.push(String(rec.model));
    return emit(id, type, data);
  };
  f.behave([JUDGE, WITH_RULE, WITHOUT]);
  const practice = f.practise();
  await f.until(() => f.runs.learned.find(f.rule.id)?.weight === 2 && !practice.state().practising && practice.state().last, "the free-model retest", 120_000);
  assert.deepEqual([...new Set(models)], ["free-one-free"]);
  assert.equal(practice.state().last!.line, "Practised “" + RULE + "”: kept the lesson.");
});

test("a refused free call stops practice until tomorrow with no error and no lost lesson", slow, async (t) => {
  const f = await fading(t);
  f.behave([{ match: "format the date", do: [{ refusal: REFUSAL }] }]);
  const errors: string[] = [];
  t.mock.method(console, "error", (line: string) => errors.push(line));
  const practice = f.practise();
  await f.until(() => f.runs.learned.today().sessions === 1 && !practice.state().practising, "the refused practice", 120_000);
  // It is not tried again today.
  await new Promise((done) => setTimeout(done, 700));
  assert.equal(f.runs.learned.today().sessions, 1, "no new practice was started");
  assert.equal(f.runs.learned.find(f.rule.id)?.weight, 1);
  assert.equal(f.runs.learned.retired().length, 0);
  assert.equal(practice.state().last, null);
  assert.deepEqual(errors, []);
  assert.equal(f.events.filter((e) => e.type === "notice").length, 0, "no error shown to him");
});
