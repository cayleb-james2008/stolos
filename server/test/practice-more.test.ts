// Learning from a correction later in a run, from a proved repair, from Claude or ChatGPT runs, and lessons on the
// same thing that merge without touching the rest.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fixture, skip } from "./run-harness.ts";
import { Practice } from "../src/practice/practice.ts";
import { Learned, type Rule } from "../src/practice/learned.ts";
import { findAll } from "../src/practice/find.ts";
import { readAnswer } from "../src/practice/coach.ts";
import type { FleetEvent } from "../src/types.ts";
import { answer, COACH, JUDGE, MUST, right, RULE, SIMILAR, SIMILAR_MUST, WITH_RULE, WITHOUT, wrong } from "./practice-kit.ts";

const slow = { skip, timeout: 240_000 };

const rec = (id: string, projectId: string, text: string): Rule => ({
  id, text, projectId,
  from: { projectId, sessionId: "s", title: "t", asked: "a", said: "s" },
  right: { with: [2, 2], without: [0, 2] },
  at: 1,
});

test("lessons on the same thing merge into one, an edit touches one entry, and the rest stay as they were", (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "learned-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const learned = new Learned(dir);
  const first = rec("r1", "p", "Dates in this project are written 31.12.2026");
  const other = rec("r2", "p", "Run the tests before you finish a change");
  learned.add(first);
  learned.add(other);
  learned.add(rec("r3", "p", "Dates in this project are always written day.month.year, never ISO"));
  const rules = learned.rules();
  assert.equal(rules.length, 2, "the two date lessons are one");
  const merged = rules.find((r) => r.id === "r1")!;
  assert.match(merged.text, /31\.12\.2026/);
  assert.match(merged.text, /day\.month\.year|never ISO/);
  assert.ok(merged.text.length <= 240);
  assert.deepEqual(rules.find((r) => r.id === "r2"), other, "the other lesson is untouched");

  // An edit changes one entry and never rewrites another.
  const before = JSON.parse(fs.readFileSync(path.join(dir, "learned.json"), "utf8"));
  assert.equal(learned.edit("r2", { text: "Run the tests before you report done" }), true);
  const after = JSON.parse(fs.readFileSync(path.join(dir, "learned.json"), "utf8"));
  assert.deepEqual(after.rules.find((r: Rule) => r.id === "r1"), before.rules.find((r: Rule) => r.id === "r1"));
  assert.equal(after.rules.find((r: Rule) => r.id === "r2").text, "Run the tests before you report done");
});

test("a repair is found when a check failed, the agent fixed it, and the same check passed, also in one turn", () => {
  const sequence = (type: string, data: Record<string, unknown>, seq: number): FleetEvent => ({ seq, at: seq, type, data });
  const events: FleetEvent[] = [
    sequence("user.message", { text: "format the date", turnId: "t0" }, 1),
    sequence("message.delta", { role: "agent", text: "try" }, 2),
    sequence("check", { command: "node --test", state: "failed", exit: 1, line: "1 failed", tail: "bad date", when: "after", from: "bad", to: "bad" }, 3),
    sequence("message.delta", { role: "agent", text: "fixed" }, 4),
    sequence("check", { command: "node --test", state: "passed", exit: 0, line: "1 passed", tail: "", when: "after", from: "good", to: "good" }, 5),
    sequence("changes", { turnId: "t0", from: "start", to: "good", files: [{ path: "date.js" }] }, 6),
    sequence("turn.ended", { turnId: "t0", stopReason: "end_turn" }, 7),
  ];
  const found = findAll(events);
  assert.equal(found.length, 1);
  assert.equal(found[0]!.kind, "repair");
  assert.equal(found[0]!.asked, "format the date");
  assert.equal(found[0]!.before, "start");
  assert.equal(found[0]!.firstEnd, "bad");
  assert.equal(found[0]!.after, "good");
  assert.equal(found[0]!.command, "node --test");
  assert.match(found[0]!.failure ?? "", /1 failed/);
  assert.equal(found[0]!.reply, "try");
  assert.equal(found[0]!.fixedReply, "tryfixed");
  // A failed check with no change to fix it is not a repair.
  assert.deepEqual(findAll(events.filter((e) => e.type !== "changes").map((e, i) => ({ ...e, seq: i + 1, at: i + 1 }))), []);
  // A lesson that only describes the failure is not kept as a repair lesson.
  const bad = '```json\n{"rule": "The check failed because the date was wrong", "general": false, "must": "right"}\n```';
  assert.equal(readAnswer(bad, [], "repair"), null);
  const good = '```json\n{"rule": "Write dates as day.month.year in date.js", "general": false, "must": "right"}\n```';
  assert.equal(readAnswer(good, [], "repair")?.rule, "Write dates as day.month.year in date.js");
});

async function seeded(t: Parameters<typeof fixture>[0], opts: { model?: string; connection?: string } = {}) {
  const realHome = process.env.HOME;
  const f = await fixture(t);
  const home = path.join(f.root, "home");
  fs.mkdirSync(home);
  process.env.HOME = home;
  t.after(() => void (process.env.HOME = realHome));
  const behave = (list: unknown[]) => f.put(".fake-fx/behave.json", JSON.stringify(list));
  f.put("date.js", 'export const date = "";\n');
  f.put("date.test.js", 'import test from "node:test";\nimport assert from "node:assert";\nimport { date } from "./date.js";\ntest("date", () => assert.match(date, /31\\.12\\.2026/));\n');
  const tree = (await f.runs.snapshots.take(f.project)).tree;
  f.runs.learned.exams.saveJob({ ruleId: "job_earlier", projectId: f.projectId, message: SIMILAR, tree, must: SIMILAR_MUST, at: 1, sessionId: "ses_earlier", turn: 1 });
  f.store.updateSession(f.id, { connection: opts.connection ?? "opencode-go", model: opts.model ?? "m" });
  const practise = (runs = f.runs, idleMs = 100) => {
    const practice = new Practice(runs, { idleMs });
    t.after(() => practice.close());
    return practice;
  };
  const judged = (practice: Practice, runs = f.runs) => f.until(() => runs.learned.judged(f.id) !== undefined && !practice.state().practising, "practice", 120_000);
  return { ...f, home, behave, practise, judged };
}

test("a correction of a later request teaches too, not only one of the first", slow, async (t) => {
  const f = await seeded(t);
  fs.rmSync(path.join(f.project, "date.test.js"));
  f.store.updateSession(f.id, { model: "m" });
  // Turn 1 is fine. Turn 2 is a new request that comes out wrong. Turn 3 corrects it.
  f.put(".fake-fx/behave.json", JSON.stringify([
    { match: "Practice review", do: [{ say: answer({ corrections: [3] }) }] },
    JUDGE,
    { match: "first job", do: [{ write: ["a.txt", "one\n"] }, { say: "done one" }] },
    { match: "format the date", told: RULE, do: [right] },
    { match: "format the date", do: [wrong] },
    { match: "no, like this", do: [right] },
  ]));
  await f.go("first job");
  await f.go("format the date");
  await f.go("no, like this");
  const before = f.runs.learned.rules().length;
  const practice = f.practise();
  await f.judged(practice);
  assert.equal(before, 0);
  const rules = f.runs.learned.rules();
  assert.equal(rules.length, 1);
  assert.equal(rules[0]!.text, RULE);
  assert.equal(rules[0]!.from.said, "no, like this");
});

test("work that proved itself teaches what made the fix work", slow, async (t) => {
  const f = await seeded(t);
  f.store.updateSession(f.id, { model: "m" });
  f.behave([
    { match: "Practice review", do: [{ say: answer({ corrections: [] }) }] },
    JUDGE,
    { match: "please format the date", told: RULE, do: [right, { sh: "node --test" }] },
    { match: "please format the date", do: [wrong, { sh: "node --test" }] },
    { match: "now fix it", do: [right, { sh: "node --test" }] },
  ]);
  await f.go("please format the date");
  await f.go("now fix it");
  const practice = f.practise();
  await f.judged(practice);
  const rules = f.runs.learned.rules();
  assert.equal(rules.length, 1);
  assert.equal(rules[0]!.text, RULE);
  assert.doesNotMatch(rules[0]!.text, /failed|check/i);
});

test("a run on Claude or ChatGPT teaches the same way on a free model", slow, async (t) => {
  const f = await seeded(t, { connection: "chatgpt", model: "gpt-5.6-luna" });
  const seen: string[] = [];
  f.behave([
    { match: "Practice review", do: [{ say: answer() }] },
    JUDGE,
    { match: "please format the date", told: RULE, do: [right] },
    { match: "please format the date", do: [wrong] },
    { match: "no, write it like 31.12.2026", do: [right] },
  ]);
  Object.defineProperty(f.runs, "connections", {
    value: { list: async () => [{ id: "opencode-go", name: "OpenCode Go", state: "ready", models: [{ id: "free-1-free", name: "Free", free: true }], usage: [] }] },
  });
  const emit = f.runs.events.emit.bind(f.runs.events);
  f.runs.events.emit = (id, type, data) => {
    const session = id ? f.store.getSession(id) : undefined;
    if (type === "user.message" && session?.practice && !session.practice.bare) seen.push(String(session.practice.rules.join(" ")));
    return emit(id, type, data);
  };
  await f.go("please format the date");
  await f.go("no, write it like 31.12.2026");
  const practice = f.practise();
  await f.judged(practice);
  const rules = f.runs.learned.rules();
  assert.equal(rules.length, 1);
  assert.equal(rules[0]!.text, RULE);
  assert.ok(seen.length >= 3, "practice ran on the free model");
});
