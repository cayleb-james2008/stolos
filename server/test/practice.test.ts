// The whole way: corrected once, practised alone, kept only when the rule made the difference.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { skip } from "./run-harness.ts";
import { searchRuns } from "../src/run-search.ts";
import { recentProjectRuns } from "../src/project-memory.ts";
import { answer, COACH, corrected, FIX, JUDGE, MUST, right, RULE, ruleNamed, WITH_RULE, WITHOUT, wrong } from "./practice-kit.ts";
import { removeProject } from "../src/run/projects.ts";

const slow = { skip, timeout: 240_000 };
/** What came with the last message sent in a project. */
const told = (log: any[]) => log.filter((n) => n.kind === "prompt").at(-1)!.blocks.join("\n");

test("a corrected request becomes a rule with its evidence, and it goes next to every later message", slow, async (t) => {
  const f = await corrected(t);
  const before = fs.readFileSync(path.join(f.project, "date.js"), "utf8");
  const practice = f.practise();
  await f.judged(practice);

  // The two answers with the rule were worded differently, and both count.
  const [rule] = practice.state().rules;
  assert.equal(rule?.text, RULE);
  assert.deepEqual(rule!.right, { with: [4, 4], without: [0, 4] });
  assert.equal(rule!.projectId, f.projectId);
  assert.equal(rule!.everywhere, undefined);
  assert.equal(rule!.from.said, "no, write it like 31.12.2026");
  assert.deepEqual(f.of("learned"), [{ id: rule!.id, text: RULE, right: rule!.right, general: false, model: "m" }]);
  assert.equal(f.runs.learned.exams.all()[0]?.must, MUST);
  const today = practice.state().today;
  assert.equal(today.sessions, 1);
  // Coach, two proofs, and two tries with the rule and two without on each of two jobs, each judged: nineteen runs.
  assert.equal(today.tokens, 1900);

  // The screen never heard of the hidden runs, and nothing of them is left.
  assert.ok(f.events.some((e) => e.type === "learned.updated" && e.data.practising));
  assert.deepEqual([...new Set(f.events.map((e) => e.sessionId).filter(Boolean))], [f.id]);
  assert.equal(f.store.listSessions(undefined, true).length, 1);
  assert.equal(f.store.listProjects(true).length, 1);
  assert.deepEqual(f.copies(), []);
  assert.deepEqual(fs.readdirSync(path.join(f.data, "sessions")), [f.id + ".jsonl"]);
  assert.equal(fs.readdirSync(path.join(f.data, "shadow")).length, 1, "only the real project has snapshots");
  // Nor private copies of the files no snapshot holds, which every turn in a copy with ignored files makes.
  assert.deepEqual(fs.existsSync(path.join(f.data, "attic")) ? fs.readdirSync(path.join(f.data, "attic")) : [], []);
  assert.ok(!fs.readdirSync(path.join(f.data, "shadow")).some((name) => name.endsWith(".attic")));
  assert.equal(fs.readFileSync(path.join(f.project, "date.js"), "utf8"), before);

  // The run that is already open gets it with its next message, and loses it with the one after forgetting.
  await f.go("hello there");
  assert.match(told(f.notes()), new RegExp("Learned from the user's corrections in earlier runs\\. They hold here:\\n- " + RULE));
  assert.doesNotMatch(String(f.notes("session/new").at(-1)?.system ?? f.notes("session/resume").at(-1)?.system), new RegExp(RULE));
  assert.equal(practice.forget(rule!.id), true);
  await f.go("hello again");
  assert.doesNotMatch(told(f.notes()), new RegExp(RULE));
  assert.deepEqual(f.runs.learned.exams.all(), []);
  assert.equal(practice.forget(rule!.id), false);
});

test("a rule meant for everywhere stays in its project until he says so", slow, async (t) => {
  const f = await corrected(t);
  f.behave([JUDGE, { match: "Practice review", do: [{ say: answer({ general: true }) }] }, FIX, WITH_RULE, WITHOUT]);
  const practice = f.practise();
  await f.judged(practice);
  const [rule] = practice.state().rules;
  assert.equal(rule!.projectId, f.projectId);
  assert.equal(rule!.everywhere, "suggested");
  assert.deepEqual(f.runs.learned.textFor("another"), []);

  const other = path.join(f.root, "q");
  fs.mkdirSync(path.join(other, ".fake-fx"), { recursive: true });
  const elsewhere = (await f.runs.create(f.store.addProject(other).id)).session.id;
  const say = async (words: string) => {
    const ended = () => f.events.filter((e) => e.type === "turn.ended" && e.sessionId === elsewhere).length;
    const before = ended();
    await f.runs.prompt(elsewhere, words);
    await f.until(() => ended() > before, "the other project");
    return told(fs.readFileSync(path.join(other, ".fake-fx", "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  };
  assert.doesNotMatch(await say("hello"), /Learned from/);
  assert.equal(practice.everywhere(rule!.id), true);
  assert.equal(practice.state().rules[0]!.projectId, null);
  assert.equal(practice.state().rules[0]!.everywhere, undefined);
  assert.equal(practice.state().rules[0]!.from.projectId, f.projectId);
  // The rule was proved on model m; the fake engine names its own unless the run's model is set.
  f.store.updateSession(elsewhere, { model: "m" });
  assert.match(await say("hello again"), new RegExp(RULE));
  await removeProject(f.runs, f.projectId);
  assert.deepEqual(f.runs.learned.textFor("another"), [RULE], "it outlives the project it came from");
});

for (const [name, behave] of [
  ["a rule that makes no difference", [JUDGE, COACH, { match: "format the date", do: [right] }]],
  ["a rule that does not help", [JUDGE, COACH, { match: "format the date", do: [] }]],
] as const) {
  test(name + " is dropped", slow, async (t) => {
    const f = await corrected(t);
    f.behave([...behave]);
    await f.judged(f.practise());
    assert.deepEqual(f.runs.learned.rules(), []);
    assert.equal(f.runs.learned.today().sessions, 1);
  });
}

for (const [name, behave] of [
  ["a judge that passes the corrected answer", [{ match: "What has to be true", do: [{ say: '{"meets": true, "why": "fine"}' }] }, COACH, WITH_RULE, WITHOUT]],
  ["a judge that fails the right answer", [{ match: "What has to be true", do: [{ say: '{"meets": false, "why": "no"}' }] }, COACH, WITH_RULE, WITHOUT]],
  ["no correction", [JUDGE, { match: "Practice review", do: [{ say: '{"rule": null}' }] }]],
] as const) {
  test("nothing is learned with " + name, slow, async (t) => {
    const f = await corrected(t);
    f.behave([...behave]);
    await f.judged(f.practise());
    assert.deepEqual(f.runs.learned.rules(), []);
    assert.equal(f.runs.learned.today().sessions, 0, "nothing was practised");
    assert.equal(f.pending(), undefined);
    assert.deepEqual(f.copies(), []);
  });
}

test("a judge that cannot be read is asked again, and twice unreadable is one error; two errors end it", slow, async (t) => {
  const f = await corrected(t);
  f.behave([{ match: "What has to be true", do: [{ say: "I would say so." }] }, COACH, WITH_RULE, WITHOUT]);
  const errors: string[] = [];
  t.mock.method(console, "error", (line: string) => errors.push(line));
  await f.judged(f.practise());
  assert.equal(errors.filter((e) => /judge gave no answer/.test(e)).length, 2);
  assert.deepEqual(f.runs.learned.rules(), []);
  // The coach once, then the judge twice in each of the two tries.
  assert.equal(f.runs.learned.today().tokens, 500);
});

test("an answer that can be read the second time counts, and a judge that changed the work does not", slow, async (t) => {
  const f = await corrected(t);
  const first = { match: "What has to be true", do: [{ once: "judged-before", do: [{ write: ["date.js", "31.12.2026 by the judge"] }, { say: '{"meets": true}' }], else: [{ judge: ["date.js", "31.12.2026"] }] }] };
  f.behave([first, COACH, FIX, WITH_RULE, WITHOUT]);
  await f.judged(f.practise());
  assert.equal(f.runs.learned.rules()[0]?.text, RULE);
});

test("an old exam that now fails drops the new rule", slow, async (t) => {
  const f = await corrected(t);
  const tree = (await f.runs.snapshots.take(f.project)).tree;
  f.runs.learned.exams.save({ ruleId: "rule_old", projectId: f.projectId, message: "the old task", tree, must: "OLD MUST", at: 1 });
  f.behave([
    { match: "OLD MUST", do: [{ judge: ["old.txt", "fine"] }] },
    JUDGE,
    COACH,
    { match: "the old task", told: RULE, do: [{ write: ["old.txt", "worse"] }] },
    { match: "the old task", do: [{ write: ["old.txt", "fine"] }] },
    WITH_RULE,
    WITHOUT,
  ]);
  await f.judged(f.practise());
  assert.deepEqual(f.runs.learned.rules(), []);
  assert.equal(f.runs.learned.today().sessions, 1);
  assert.deepEqual(f.runs.learned.exams.all().map((e) => e.ruleId), ["rule_old"]);
});

test("an old exam that still passes lets the new rule in", slow, async (t) => {
  const f = await corrected(t);
  const tree = (await f.runs.snapshots.take(f.project)).tree;
  f.runs.learned.exams.save({ ruleId: "rule_old", projectId: f.projectId, message: "the old task", tree, must: "OLD MUST", at: 1 });
  f.behave([{ match: "OLD MUST", do: [{ judge: ["old.txt", "fine"] }] }, JUDGE, COACH, { match: "the old task", do: [{ write: ["old.txt", "fine"] }] }, WITH_RULE, WITHOUT]);
  await f.judged(f.practise());
  assert.equal(f.runs.learned.rules()[0]?.text, RULE);
});

test("broken off in the middle, it goes on later without measuring anything again, also after a restart", slow, async (t) => {
  const f = await corrected(t);
  const hang = [{ say: "thinking" }, { hang: true }];
  f.behave([JUDGE, COACH, WITH_RULE, { match: "format the date", do: hang }]);
  const first = f.practise();
  await f.until(() => f.pending()?.with[0] === 2 && f.pending()?.with[1] === 2 && f.inCopies().length, "the try without the rule", 120_000);
  await first.close();
  const saved = f.pending()!;
  assert.equal(saved.errors, 0, "stopping it uses up no try");
  assert.deepEqual([saved.proof, saved.with, saved.without, saved.spent], [{ first: true, fixed: true }, [2, 2], [0, 0], true]);
  // From here on the coach would find nothing and the proof would fail; the rest of the measurement goes on.
  f.behave([{ match: "Practice review", do: [{ say: '{"rule": null}' }] }, JUDGE, WITH_RULE, { match: "format the date", do: [wrong] }]);
  await f.runs.dispose();
  const again = f.make();
  // The day is full: a session that was already counted is still finished.
  for (let i = 0; i < 2; i++) again.runs.learned.spend();
  await f.judged(f.practise(again.runs), again.runs);
  assert.deepEqual(again.runs.learned.rules()[0]?.right, { with: [4, 4], without: [0, 4] });
  assert.equal(again.runs.learned.today().sessions, 3, "counted once");
});

test("a message from him, opening a run to type, or the switch stops the practice and cleans up", slow, async (t) => {
  const f = await corrected(t);
  f.behave([{ match: "Practice review", do: [{ say: "thinking" }, { hang: true }] }]);
  // Long enough that a practice that stopped is seen before the next one starts.
  const practice = f.practise(f.runs, 2000);
  const hidden = () => f.store.listSessions(undefined, true).find((s) => s.hidden && s.status === "running");
  const running = () => f.until(() => practice.state().practising && hidden() && f.inCopies().length, "practice to run", 60_000);
  const gone = () => f.until(() => !practice.state().practising && !f.copies().length && !f.inCopies().length, "the clean-up", 10_000);

  await running();
  // Hidden from every list he or a later agent reads.
  assert.equal(f.runs.state().sessions.length, 1);
  assert.equal(f.runs.state().projects.length, 1);
  assert.equal(searchRuns(f.store, "Practice").results.length, 0);
  assert.doesNotMatch(recentProjectRuns(f.store, hidden()!.projectId), /Practice/);
  practice.switch(false);
  await gone();
  assert.equal(f.runs.state().settings.practice, false);
  await new Promise((done) => setTimeout(done, 600));
  assert.equal(practice.state().practising, null, "off means off");
  practice.switch(true);

  await running();
  f.runs.warm(f.id);
  await gone();

  await running();
  const started = Date.now();
  const turn = f.go("hello");
  await gone();
  assert.ok(Date.now() - started < 5000, "stopped in " + (Date.now() - started) + " ms");
  assert.equal((await turn).end.stopReason, "end_turn");
  assert.equal(f.store.listSessions(undefined, true).length, 1);
  assert.equal(f.store.listProjects(true).length, 1);
  assert.equal(f.runs.learned.judged(f.id), undefined);
});

test("copies and hidden runs left by a crash are removed at start-up", { skip }, async (t) => {
  const f = await corrected(t);
  const copy = path.join(f.data, "copies", "copy_left", "p");
  fs.mkdirSync(path.join(copy, "locked"), { recursive: true });
  fs.writeFileSync(path.join(copy, "locked", "f"), "x");
  fs.chmodSync(path.join(copy, "locked"), 0o500);
  const project = f.store.addHiddenProject(copy);
  await f.runs.snapshots.take(copy);
  // Killed between two hidden runs: no record names this one.
  const between = path.join(f.data, "copies", "copy_between", "p");
  fs.mkdirSync(between, { recursive: true });
  fs.writeFileSync(path.join(between, "f"), "x");
  await f.runs.snapshots.take(between);
  const now = Date.now();
  f.store.addSession({ id: "ses_left", projectId: project.id, fxSessionId: null, title: "Practice", createdAt: now, updatedAt: now, status: "running", turns: 1, hidden: true, practice: { rules: [], memoryOf: f.projectId, hide: [] } });
  f.runs.events.emit("ses_left", "user.message", { text: "x", turnId: "t" });
  f.store.saveNow();

  const again = f.make();
  assert.equal(again.store.listSessions(undefined, true).length, 1);
  assert.equal(again.store.listProjects(true).length, 1);
  assert.ok(!fs.existsSync(path.join(f.data, "copies")));
  assert.ok(!fs.existsSync(again.store.sessionLogPath("ses_left")));
  assert.equal(fs.readdirSync(path.join(f.data, "shadow")).length, 1);
});

test("it leaves a full day and a busy connection alone", slow, async (t) => {
  const f = await corrected(t);
  let asked = 0;
  Object.defineProperty(f.runs, "connections", { value: { list: async () => (asked++, [{ id: "opencode-go", state: "ready", usage: [{ percent: 61 }] }]) } });
  const nothing = async () => {
    await new Promise((done) => setTimeout(done, 700));
    assert.ok(!f.events.some((e) => e.type === "learned.updated" && e.data.practising), "nothing was practised");
  };
  f.practise();
  await nothing();
  assert.equal(asked, 1, "the service is asked about usage at most every ten minutes");
  for (let i = 0; i < 3; i++) f.runs.learned.spend();
  await nothing();
});

test("a free model is practised with however full the plan is", slow, async (t) => {
  const f = await corrected(t, { model: "some-1.0-free" });
  let asked = 0;
  Object.defineProperty(f.runs, "connections", { value: { list: async () => (asked++, []) } });
  await f.judged(f.practise());
  assert.equal(asked, 0);
  assert.equal(f.runs.learned.rules()[0]?.text, RULE);
});

test("coach and judge get no rules and no reminder; attempts get exactly the rules being tried", slow, async (t) => {
  const f = await corrected(t);
  f.runs.learned.add(ruleNamed("rule_kept", f.projectId));
  // Coach or judge would be useless here if anything of Stolos's came with their message.
  const extra = "[Stolos, not the user";
  f.behave([
    { match: "Practice review", told: extra, do: [] },
    { match: "What has to be true", told: extra, do: [] },
    COACH, JUDGE, FIX, WITH_RULE, WITHOUT,
  ]);
  const given: string[] = [];
  const emit = f.runs.events.emit.bind(f.runs.events);
  f.runs.events.emit = (id, type, data) => {
    const practice = id ? f.store.getSession(id)?.practice : undefined;
    if (type === "user.message" && practice && !practice.bare) given.push(practice.rules.join(" + "));
    return emit(id, type, data);
  };
  await f.judged(f.practise());
  assert.equal(f.runs.learned.rules()[0]?.text, RULE);
  const withRule = RULE + " + A KEPT RULE";
  assert.deepEqual(given, [withRule, withRule, "A KEPT RULE", "A KEPT RULE", withRule, withRule, "A KEPT RULE", "A KEPT RULE"]);
});
