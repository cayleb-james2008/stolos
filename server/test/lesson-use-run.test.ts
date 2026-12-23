// An old lesson is tried again on a real job when the model changes, and a lesson used on a job that then goes
// wrong is tried again there and drops itself when it hurt the job.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fixture, skip } from "./run-harness.ts";
import { Practice } from "../src/practice/practice.ts";
import type { Rule } from "../src/practice/learned.ts";
import { START_WEIGHT } from "../src/practice/odds.ts";
import { answer, FIX, JUDGE, MUST, right, RULE, SIMILAR, SIMILAR_MUST, WITH_RULE, WITHOUT, wrong } from "./practice-kit.ts";

const slow = { skip, timeout: 300_000 };

/** A project where the agent gets dates wrong, a similar earlier job, and one kept lesson proved on model m. */
async function seeded(t: Parameters<typeof fixture>[0]) {
  const realHome = process.env.HOME;
  const f = await fixture(t);
  const home = path.join(f.root, "home");
  fs.mkdirSync(home);
  process.env.HOME = home;
  t.after(() => void (process.env.HOME = realHome));
  const behave = (list: unknown[]) => f.put(".fake-fx/behave.json", JSON.stringify(list));
  behave([]);
  f.put("date.js", 'export const date = "";\n');
  const tree = (await f.runs.snapshots.take(f.project)).tree;
  f.runs.learned.exams.saveJob({ ruleId: "job_earlier", projectId: f.projectId, message: SIMILAR, tree, must: SIMILAR_MUST, at: 1, sessionId: "ses_earlier", turn: 1 });
  f.store.updateSession(f.id, { connection: "opencode-go", model: "m" });
  const now = Date.now();
  const rule: Rule = {
    id: "rule_kept", text: RULE, projectId: f.projectId,
    from: { projectId: f.projectId, sessionId: f.id, title: "please format the date", asked: "please format the date", said: "no, write it like 31.12.2026" },
    right: { with: [4, 4], without: [0, 4] }, at: now, model: "m", weight: START_WEIGHT, usedAt: now,
  };
  f.runs.learned.add(rule);
  f.runs.learned.exams.save({ ruleId: rule.id, projectId: f.projectId, message: "please format the date", tree, must: MUST, at: now });
  const practise = () => {
    const practice = new Practice(f.runs, { idleMs: 100 });
    t.after(() => practice.close());
    return practice;
  };
  return { ...f, behave, practise, rule };
}

test("an old lesson is tried again on its real job when the model changes", slow, async (t) => {
  const f = await seeded(t);

  // A message on another model marks it untrusted at once, and it is not sent with that message.
  assert.deepEqual(f.runs.learned.forMessage(f.projectId, { connection: "opencode-go", model: "m2" }), []);
  assert.equal(f.runs.learned.find(f.rule.id)?.staleFor?.model, "m2");
  assert.ok(!f.runs.learned.textFor(f.projectId).includes(RULE));

  // While nothing else runs, it is tried again on its saved job under the new model: right with it, wrong without.
  f.behave([JUDGE, WITH_RULE, WITHOUT]);
  const practice = f.practise();
  await f.until(() => f.runs.learned.find(f.rule.id)?.model === "m2" && !practice.state().practising, "the retest", 240_000);
  const after = f.runs.learned.find(f.rule.id)!;
  assert.equal(after.staleFor, undefined);
  assert.ok(after.weight! > START_WEIGHT, "still helping raises it");
  assert.deepEqual(f.runs.learned.forMessage(f.projectId, { connection: "opencode-go", model: "m2" }).map((r) => r.text), [RULE]);
});

test("a lesson used on a job that then goes wrong drops itself when it hurt the job", slow, async (t) => {
  const f = await seeded(t);

  // A new request gets the kept lesson, comes out wrong, and the user corrects it.
  f.behave([
    { match: "Practice review", do: [{ say: answer({ rule: "Write dates day first", corrections: [2], must: MUST }) }] },
    JUDGE,
    FIX,
    { match: "format the date", told: RULE, do: [wrong] },
    { match: "format the date", do: [right] },
  ]);
  await f.go("please format the date");
  await f.go("no, write it like 31.12.2026");
  f.runs.learned.recordUse(f.id, [f.rule.id]);

  const practice = f.practise();
  await f.until(() => f.runs.learned.judged(f.id) === 2 && !practice.state().practising, "practice", 240_000);
  assert.equal(f.runs.learned.find(f.rule.id), undefined);
  assert.deepEqual(f.runs.learned.rules(), []);
  const gone = f.runs.learned.retired().find((r) => r.id === f.rule.id);
  assert.equal(gone?.how, "dropped");
  assert.match(gone!.reason, /Used on a job that then went wrong/);
  assert.match(gone!.reason, /right without it and wrong with it/);
});
