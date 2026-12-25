import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { coachPrompt } from "../src/practice/coach.ts";
import { similarJob } from "../src/practice/lesson-match.ts";
import { learnFrom } from "../src/practice/lesson.ts";
import type { Candidate } from "../src/practice/find.ts";
import type { Job } from "../src/practice/lesson-measure.ts";
import { fixture, skip } from "./run-harness.ts";
import { answer, JUDGE, right, RULE, SIMILAR, SIMILAR_MUST, WITH_RULE, WITHOUT, wrong } from "./practice-kit.ts";
import { Session } from "../src/run/session.ts";
import { beside } from "../src/run/message.ts";
import type { Agent } from "../src/run/agent.ts";
import type { Shared } from "../src/run/shared.ts";
import type { FleetEvent, SessionRec } from "../src/types.ts";

const candidate = (over: Partial<Candidate> = {}): Candidate => ({
  kind: "correction",
  turn: 1,
  asked: "format the invoice date",
  before: "t0",
  firstEnd: "t1",
  reply: "done",
  after: "t2",
  seconds: 10,
  later: [{ n: 2, said: "use day.month.year", files: ["date.ts"], from: "t1", to: "t2", reply: "fixed" }],
  ...over,
});

test("coachPrompt and repairPrompt strictly scope must to the diff", () => {
  const corr = coachPrompt(candidate(), "date.ts (changed)\n-old\n+new\n");
  assert.match(corr, /untouched functions/i);
  assert.match(corr, /other files/i);
  assert.match(corr, /unrelated behavior/i);

  const rep = coachPrompt(
    candidate({ kind: "repair", command: "npm test", failure: "boom", later: [] }),
    "date.ts (changed)\n-old\n+new\n",
  );
  assert.match(rep, /untouched functions/i);
  assert.match(rep, /other files/i);
  assert.match(rep, /unrelated behavior/i);
});

test("similarJob matches via stemmed tokens, concepts, and rule overlap, and rejects unrelated jobs", () => {
  const saved = [
    { ruleId: "job_unrelated", projectId: "p1", message: "configure oauth webhook secret rotation", tree: "t", must: "m", at: 1, sessionId: "s0", turn: 1 },
    { ruleId: "job_rule", projectId: "p1", message: "render timestamps in the invoice export", tree: "t", must: "m", at: 2, sessionId: "s1", turn: 1 },
    { ruleId: "job_self", projectId: "p1", message: "format the invoice date", tree: "t", must: "m", at: 3, sessionId: "ses_cur", turn: 1 },
  ];
  const job = {
    session: { id: "ses_cur" },
    runs: { learned: { exams: { jobs: () => saved } } },
  } as unknown as Job;

  // Rejects unrelated job with 0 overlap.
  const none = similarJob(job, candidate({ asked: "adjust sidebar border spacing" }), "p1", "keep borders thin");
  assert.equal(none, undefined);

  // Matches via asked + rule stemmed word overlap (excluding self).
  const hit = similarJob(job, candidate({ asked: "format the date" }), "p1", "Use timestamps on invoice exports");
  assert.equal(hit?.ruleId, "job_rule");
});

test("explicit compact() marks session and next user message re-picks once under stage summary", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-compact-pick-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, "proj");
  const data = path.join(root, "data");
  const skillDir = path.join(project, ".agents", "skills", "date-guide");
  fs.mkdirSync(skillDir, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, "SKILL.md"),
    "---\nname: date-guide\ndescription: Format invoice dates as day.month.year\n---\nAlways format invoice dates as 31.12.2026.\n",
  );

  const rec: SessionRec = {
    id: "ses_compact_1",
    projectId: "p1",
    title: "Date formatting",
    fxSessionId: null,
    status: "idle",
    turns: 1,
    createdAt: 1,
    updatedAt: 1,
    connection: "opencode-go",
    model: "test-model",
  };
  const events: FleetEvent[] = [
    { seq: 1, at: 1, type: "user.message", data: { text: "Please format the invoice dates properly" } },
  ];
  const shared = {
    store: {
      dir: data,
      getSession: (id: string) => (id === rec.id ? rec : undefined),
      updateSession: (_id: string, patch: Partial<SessionRec>) => Object.assign(rec, patch),
      listSessions: () => [rec],
      getVaultPath: () => null,
    },
    events: {
      emit: () => {},
      eventsFor: () => events,
    },
    learned: {
      forMessage: () => [],
      recordUse: () => {},
      rules: () => [],
      textFor: () => [],
    },
    idleMs: 0,
  } as unknown as Shared;
  const agent = {
    ensure: async () => ({ compact: async () => ({ usage: null }) }),
    project: () => ({ path: project }),
    boxed: false,
    box: () => ({ reads: [] }),
    offered: () => [],
    close: async () => {},
    tmp: path.join(root, "tmp"),
    control: path.join(root, "ctl"),
  } as unknown as Agent;

  class FakeSession extends Session {
    protected agent = agent;
    protected asks = { size: 0 } as never;
    protected settle() {}
    protected forgetCards() {}
  }

  const session = new FakeSession(shared, rec.id);
  assert.equal(session.compacted, false);
  await session.compact();
  assert.equal(session.compacted, true);

  const first = await beside(shared, agent, rec, "Continue", "t2");
  assert.equal(session.compacted, false, "cleared after first user message");
  assert.ok(first.some((line) => line.includes("STILL FITS THIS RUN")), "attaches re-picked note");

  const logged = fs
    .readFileSync(path.join(data, "picker.jsonl"), "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { stage?: string });
  assert.ok(logged.some((row) => row.stage === "summary"), "logged under stage summary");

  const second = await beside(shared, agent, rec, "Continue", "t3");
  assert.equal(second.some((line) => line.includes("STILL FITS THIS RUN")), false, "only runs once after compact");
});

test("learnFrom iterates past a coached candidate with no similarJob and learns from the next candidate", { skip, timeout: 120_000 }, async (t) => {
  const realHome = process.env.HOME;
  const f = await fixture(t);
  const home = path.join(f.root, "home");
  fs.mkdirSync(home);
  process.env.HOME = home;
  t.after(() => void (process.env.HOME = realHome));

  f.put("date.js", 'export const date = "";\n');
  const tree = (await f.runs.snapshots.take(f.project)).tree;
  // Only the second candidate ("format the date") has a similar saved job.
  f.runs.learned.exams.saveJob({ ruleId: "job_earlier", projectId: f.projectId, message: SIMILAR, tree, must: SIMILAR_MUST, at: 1, sessionId: "ses_earlier", turn: 1 });
  f.store.updateSession(f.id, { connection: "opencode-go", model: "m" });
  f.put(".fake-fx/behave.json", JSON.stringify([
    { match: "completely unrelated widget", do: [{ write: ["widget.js", "export const w = 1;\n"] }, { say: "widget" }] },
    { match: "Practice review", do: [{ say: answer({ rule: "Completely unrelated widget spacing", must: "Widget uses 4px padding", corrections: [2] }) }] },
    JUDGE,
    WITH_RULE,
    WITHOUT,
    { match: "format the date", do: [wrong] },
    { match: "no, write it like 31.12.2026", do: [right] },
  ]));
  // Switch coach reply based on candidate turn text by placing a specific match first.
  f.put(".fake-fx/behave.json", JSON.stringify([
    { match: "completely unrelated widget", do: [{ say: answer({ rule: "Widget spacing rule", must: "Widget uses 4px padding", corrections: [2] }) }] },
    { match: "Practice review", do: [{ say: answer({ rule: RULE, must: "The printed due date has the form 31.12.2026", corrections: [3] }) }] },
    JUDGE,
    WITH_RULE,
    WITHOUT,
    { match: "no, write it like 31.12.2026", do: [right] },
  ]));
  const c1: Candidate = {
    kind: "correction",
    turn: 1,
    asked: "completely unrelated widget",
    before: tree,
    firstEnd: tree,
    reply: "w1",
    after: tree,
    seconds: 5,
    later: [{ n: 2, said: "adjust widget", files: ["widget.js"], from: tree, to: tree, reply: "w2" }],
  };
  await f.go("please format the date");
  const afterWrong = (await f.runs.snapshots.take(f.project)).tree;
  await f.go("no, write it like 31.12.2026");
  const afterRight = (await f.runs.snapshots.take(f.project)).tree;
  const c2: Candidate = {
    kind: "correction",
    turn: 2,
    asked: "please format the date",
    before: tree,
    firstEnd: afterWrong,
    reply: "wrong",
    after: afterRight,
    seconds: 5,
    later: [{ n: 3, said: "no, write it like 31.12.2026", files: ["date.js"], from: afterWrong, to: afterRight, reply: "right" }],
  };
  const pending = { turns: 2, errors: 0, spent: false, proof: {}, with: [0, 0] as [number, number], without: [0, 0] as [number, number], similar: { with: [0, 0] as [number, number], without: [0, 0] as [number, number] }, exams: {} };
  const kept = await learnFrom({
    runs: f.runs,
    session: f.store.getSession(f.id)!,
    candidates: [c1, c2],
    model: { connection: "opencode-go", model: "m" },
    pending,
    signal: new AbortController().signal,
    limitMs: 30_000,
  });
  assert.ok(kept, "kept lesson from second candidate");
  assert.equal(kept.text, RULE);
  assert.ok(f.runs.learned.exams.jobs().some((e) => e.message === "completely unrelated widget"), "first candidate exam was remembered");
});
