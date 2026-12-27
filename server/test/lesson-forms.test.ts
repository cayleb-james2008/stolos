// Lessons that go everywhere after two projects, and lessons that become a check, skill, tool or role.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { skip } from "./run-harness.ts";
import { Learned, type Rule } from "../src/practice/learned.ts";
import { formOf, lessonLines, removeForm, safeCommand, writeForm } from "../src/practice/forms.ts";
import { passJob, START_WEIGHT, TRIES, type Right } from "../src/practice/odds.ts";
import { learnedPart } from "../src/run/prompt.ts";
import { verifyChecks } from "../src/check-project.ts";
import { loadSources, clearSourceCache } from "../src/picker-sources.ts";
import { answer, corrected, FIX, JUDGE, right, RULE, WITH_RULE, WITHOUT, wrong } from "./practice-kit.ts";

const NOW = 1_800_000_000_000;
const SLOW = { skip, timeout: 240_000 };

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function make(t: { after: (fn: () => unknown) => void }) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "learned-forms-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = (id: string) => path.join(dir, "projects", id);
  fs.mkdirSync(path.join(dir, "data"));
  const learned = new Learned(path.join(dir, "data"));
  learned.projectDir = (id) => project(id);
  return { learned, dir, project };
}

const rule = (id: string, over: Partial<Rule> = {}): Rule => ({
  id, text: "Rule " + id, projectId: "p1",
  from: { projectId: "p1", sessionId: "s", title: "t", asked: "a", said: "s" },
  right: { with: [2, 2], without: [0, 2] }, at: NOW, model: "m1", weight: START_WEIGHT, usedAt: NOW,
  ...over,
});

test("a lesson proved in two projects holds in every project and names both", (t) => {
  const { learned } = make(t);
  const text = "Dates in this project are written 31.12.2026";
  learned.add(rule("r1", { text, provedIn: [{ projectId: "p1", name: "Alpha" }] }));
  // Proved in one project only: it stays there.
  assert.deepEqual(learned.textFor("p2"), []);
  assert.deepEqual(learned.forMessage("p2", { connection: "opencode-go", model: "m1" }, NOW), []);
  assert.equal(learned.find("r1")?.projectId, "p1");
  // The same lesson proved on real jobs in another project: one lesson, everywhere, with both names.
  const kept = learned.add(rule("r2", { text, projectId: "p2", provedIn: [{ projectId: "p2", name: "Beta" }] }));
  assert.equal(kept?.id, "r1");
  assert.equal(learned.rules(NOW).length, 1);
  assert.equal(learned.find("r1")?.projectId, null);
  assert.deepEqual(learned.find("r1")?.provedIn?.map((p) => p.name), ["Alpha", "Beta"]);
  assert.deepEqual(learned.textFor("p3"), [text]);
  assert.deepEqual(learned.forMessage("p3", { connection: "opencode-go", model: "m1" }, NOW).map((r) => r.text), [text]);
});

test("a lesson turned into a check, skill, tool or role leaves the message and lives in the project", (t) => {
  const { learned, project } = make(t);
  const p = project("p1");
  fs.mkdirSync(p, { recursive: true });
  const forms = [
    ["s1", "skill", "Dates are written 31.12.2026", ".fx/skills/stolos-s1/SKILL.md"],
    ["c1", "check", "grep -q 31.12.2026 date.js", ".stolos/checks/c1.sh"],
    ["t1", "tool", "node scripts/date.js", ".stolos/tools/t1.sh"],
    ["r1", "role", "Review dates in every change.", ".stolos/roles/r1.md"],
  ] as const;
  for (const [id, form, formText, where] of forms) {
    const r = rule(id, { text: "Lesson " + id, form, formText });
    const wrote = writeForm(p, r);
    assert.equal(wrote, where);
    assert.ok(fs.existsSync(path.join(p, where)), where + " was written");
    learned.add({ ...r, formPath: wrote! });
  }
  // None of them is a line in the agent's message or in the picker's lesson list.
  assert.deepEqual(learned.textFor("p1"), []);
  assert.deepEqual(learned.forMessage("p1", { connection: "opencode-go", model: "m1" }, NOW), []);
  assert.equal(lessonLines(learned.rules(NOW)), 0);
  // A check runs as a project check; a tool and a role are offered by the picker when they fit.
  assert.ok(verifyChecks(p).includes("bash .stolos/checks/c1.sh"));
  clearSourceCache();
  const ids = loadSources({ project: p, vault: null, learned: [], fresh: true }).map((c) => c.id);
  assert.ok(ids.includes("tool:t1") && ids.includes("role:r1"));
  // Forget takes the form out of the project too.
  learned.forget("c1");
  assert.ok(!fs.existsSync(path.join(p, ".stolos/checks/c1.sh")));
  removeForm(p, { id: "s1", form: "skill", formPath: ".fx/skills/stolos-s1/SKILL.md" });
  assert.ok(!fs.existsSync(path.join(p, ".fx/skills/stolos-s1")));
  // A command with chaining is not kept, a link out of the project is not followed, and a strange path deletes nothing.
  assert.equal(safeCommand("rm -rf /; echo x"), null);
  const outside = path.join(path.dirname(p), "outside");
  fs.mkdirSync(outside, { recursive: true });
  const linked = path.join(path.dirname(p), "linked");
  fs.mkdirSync(linked, { recursive: true });
  fs.symlinkSync(outside, path.join(linked, ".stolos"));
  assert.equal(writeForm(linked, rule("x1", { form: "check", formText: "true" })), null);
  assert.ok(!fs.existsSync(path.join(outside, "checks/x1.sh")));
  removeForm(p, { id: "c1", form: "check", formPath: ".stolos/../../outside" });
  assert.ok(fs.existsSync(outside));
});

test("lessons that fit a check, skill, tool or role leave fewer lines in the agent's message", (t) => {
  const { learned } = make(t);
  const rows: Rule[] = [
    rule("a", { text: "Dates are written 31.12.2026" }),
    rule("b", { text: "The due date comes from the invoice header" }),
    rule("c", { text: "Run the ledger check before reporting" }),
    rule("d", { text: "Invoices keep the customer reference" }),
    rule("e", { text: "Refunds show a minus sign" }),
    rule("f", { text: "Amounts use two decimals" }),
    rule("g", { text: "The report title is short" }),
    rule("h", { text: "VAT numbers sit beside the total" }),
  ];
  for (const r of rows) learned.add(r);
  const before = learnedPart(learned.textFor("p1")).split("\n").length - 1;
  for (const id of ["a", "c", "e", "f", "h"]) {
    const form = id === "a" ? "check" : id === "c" ? "skill" : id === "e" ? "tool" : id === "f" ? "role" : "check";
    learned.edit(id, { form, formText: "do it" });
  }
  const after = learnedPart(learned.textFor("p1")).split("\n").length - 1;
  t.diagnostic("lesson lines in every message: before " + before + ", after " + after + " (5 of 8 became checks, skills, tools or roles)");
  assert.equal(before, 8);
  assert.equal(after, 3);
});

/** A project passes the lesson's proof bar: right every try with it and wrong every try without it, on two jobs. */
function keptInProject(w: number, waste: number, next: () => number): boolean {
  const job = () => {
    const withRule: Right = [0, 0];
    const without: Right = [0, 0];
    for (let i = 0; i < TRIES; i++) withRule[0] += Number(next() < w), withRule[1]++;
    for (let i = 0; i < TRIES; i++) without[0] += Number(next() < waste), without[1]++;
    return passJob({ with: withRule, without });
  };
  return job() && job();
}

test("two-project spread and how often a lesson helps where it was not learned, by simulation", (t) => {
  const N = 100_000;
  // A lesson that truly helps: right 80% with it, right 20% without it. Kept in A, proved again in B:
  // both projects must pass the bar (own job and similar job).
  const next = rng(35);
  let spread = 0;
  let helpedWhere = 0;
  // The lesson is already proved in project A. In project B the same lesson is proved on real jobs again.
  for (let i = 0; i < N; i++) {
    if (!keptInProject(0.8, 0.2, next)) continue;
    spread++;
    if (next() < 0.8) helpedWhere++;
  }
  // Before: a lesson stayed in its own project, so a job in a third project never had it (20% right by luck).
  const before = 0.2;
  const after = 0.2 + (spread / N) * (0.8 - 0.2);
  t.diagnostic("model: a helping lesson (80% right with it, 20% without) proved in a second project: " + ((spread / N) * 100).toFixed(2) + "% of trials");
  t.diagnostic("model: a job in a third project, right before: " + (before * 100).toFixed(1) + "%, right after: " + (after * 100).toFixed(1) + "%");
  t.diagnostic("model: of the lessons that spread, right on the third project's job: " + ((helpedWhere / Math.max(1, spread)) * 100).toFixed(1) + "%");
  // A lesson that does nothing (50% right with and without it) passes one project 1 in 256 and two projects 1 in 65,536.
  const idle = rng(36);
  let falseSpread = 0;
  const M = 500_000;
  for (let i = 0; i < M; i++) if (keptInProject(0.5, 0.5, idle) && keptInProject(0.5, 0.5, idle)) falseSpread++;
  t.diagnostic("a lesson that does nothing, spread to every project: before never, after " + ((falseSpread / M) * 100).toFixed(4) + "% (" + falseSpread + " of " + M + " trials)");
  assert.ok(spread / N > 0.1 && spread / N < 0.5, "spread rate: " + spread / N);
  assert.ok(after > before);
  assert.ok(falseSpread / M < 0.001, "a lesson that does nothing spread too often");
});

test("a proved lesson becomes a skill only when it works on the real job without its message line", SLOW, async (t) => {
  const f = await corrected(t);
  f.behave([
    JUDGE,
    { match: "Practice review", do: [{ say: answer({ form: "skill", formText: "Write dates day first, like 31.12.2026" }) }] },
    FIX,
    { match: "format the date", told: "A skill in this project fits this message", do: [right] },
    WITH_RULE,
    WITHOUT,
  ]);
  const practice = f.practise();
  await f.judged(practice);
  const [kept] = practice.state().rules;
  assert.equal(kept?.form, "skill");
  assert.equal(kept?.formPath, ".fx/skills/stolos-" + kept!.id + "/SKILL.md");
  assert.ok(fs.existsSync(path.join(f.project, kept!.formPath!)), "the skill is in the project");
  assert.deepEqual(f.runs.learned.textFor(f.projectId), [], "no lesson line is left in the message");
  assert.deepEqual(f.runs.learned.forMessage(f.projectId, { connection: "opencode-go", model: "m" }), []);
  assert.equal(f.of("learned").at(-1)?.form, "skill");
});

test("a lesson whose form fails the real job stays a lesson line", SLOW, async (t) => {
  const f = await corrected(t);
  f.behave([
    JUDGE,
    { match: "Practice review", do: [{ say: answer({ form: "tool", formText: "echo dates" }) }] },
    FIX,
    WITH_RULE,
    WITHOUT,
  ]);
  const practice = f.practise();
  await f.judged(practice);
  const [kept] = practice.state().rules;
  assert.equal(kept?.text, RULE);
  assert.equal(kept?.form, undefined);
  assert.deepEqual(f.runs.learned.textFor(f.projectId), [RULE]);
});

test("a proved lesson becomes a check that runs on the real job's files", SLOW, async (t) => {
  const f = await corrected(t);
  f.behave([
    JUDGE,
    { match: "Practice review", do: [{ say: answer({ form: "check", formText: "grep -q 31.12.2026 date.js" }) }] },
    FIX,
    WITH_RULE,
    { match: "format the date", told: "A check in this project fits this message", do: [right] },
    WITHOUT,
  ]);
  const practice = f.practise();
  await f.judged(practice);
  const [kept] = practice.state().rules;
  assert.equal(kept?.form, "check");
  assert.equal(kept?.formPath, ".stolos/checks/" + kept!.id + ".sh");
  assert.ok(fs.existsSync(path.join(f.project, kept!.formPath!)), "the check is in the project");
  assert.ok(verifyChecks(f.project).includes("bash " + kept!.formPath));
  assert.ok(formOf(kept!)?.kind === "check");
  assert.deepEqual(f.runs.learned.textFor(f.projectId), []);
});
