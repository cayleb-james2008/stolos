// Measuring a candidate lesson on isolated copies: coaching, judge proof, repeated tries, old exams, and forms.
import fs from "node:fs";
import path from "node:path";
import { runCheck } from "../checks.ts";
import type { Runs } from "../run/runs.ts";
import type { SessionRec } from "../types.ts";
import { isSecretPath } from "../secret-files.ts";
import type { Candidate } from "./find.ts";
import { coachPrompt, diffText, readAnswer, type Lesson } from "./coach.ts";
import type { Exam } from "./exams.ts";
import { judge } from "./judge.ts";
import type { Pending, Rule } from "./learned.ts";
import { MIN_RIGHT, TRIES, type Counts } from "./odds.ts";
import { formOf, writeForm, type FormSpec } from "./forms.ts";
import { checkouts } from "./worktrees.ts";
import { rehearse, withCopy, type Model, type Source } from "./rehearse.ts";

const OLD_EXAMS = 2;

export type Try = { runs: Runs; model: Model; signal: AbortSignal; limitMs: number };
export type Job = Try & { session: SessionRec; candidates: Candidate[]; pending: Pending };

/** Each practice run has its own time limit. */
export const limited = (job: Try) => AbortSignal.any([job.signal, AbortSignal.timeout(job.limitMs)]);
export const save = (job: Job) => job.runs.learned.keep(job.session.id, job.pending);
export const modelKey = (model: Model) => (model.connection ?? "") + "/" + (model.model ?? "");

export const resetCounts = (counts: Counts): void => {
  counts.with[0] = 0;
  counts.with[1] = 0;
  counts.without[0] = 0;
  counts.without[1] = 0;
};

/** A free-model switch mid-practice resets earlier tries: scores from two models are never added. */
export function syncModel(job: Try & { pending?: Pending }): void {
  const p = job.pending;
  if (!p) return;
  if (!p.model) {
    if (job.model.model) {
      p.model = job.model.model;
      p.connection = job.model.connection;
    }
    return;
  }
  if (p.model === job.model.model && (p.connection ?? undefined) === (job.model.connection ?? undefined)) return;
  p.model = job.model.model;
  p.connection = job.model.connection;
  p.proof = {};
  p.with[0] = 0;
  p.with[1] = 0;
  if (Array.isArray(p.without)) {
    p.without[0] = 0;
    p.without[1] = 0;
  } else p.without = [0, 0];
  if (!p.similar || !Array.isArray(p.similar.with)) {
    p.similar = { with: [0, 0], without: [0, 0] };
  } else {
    p.similar.with[0] = 0;
    p.similar.with[1] = 0;
    if (Array.isArray(p.similar.without)) {
      p.similar.without[0] = 0;
      p.similar.without[1] = 0;
    } else p.similar.without = [0, 0];
  }
  p.exams = {};
}

export const sourceOf = (runs: Runs, projectId: string): Source | null => {
  const project = runs.store.getProject(projectId);
  return project && fs.existsSync(project.path) ? { projectId, path: fs.realpathSync(project.path) } : null;
};

export async function coach(job: Job, candidate: Candidate, source: Source): Promise<Lesson | null> {
  const { runs } = job;
  const signal = limited(job);
  const message = coachPrompt(candidate, await diffText(runs.snapshots, source.path, candidate.firstEnd, candidate.after));
  return withCopy(runs, source, candidate.after, signal, async (copy) => {
    const { reply } = await rehearse(runs, copy, { message, rules: [], bare: true, model: job.model, signal });
    return readAnswer(reply, candidate.later, candidate.kind, { dataDir: runs.store.dir });
  });
}

/** The judge on an answer that is known: the files as `state` has them, put on a copy from before the request so
 *  that it looks like any other answer. */
async function judgeKnown(job: Job, candidate: Candidate, source: Source, state: string, reply: string): Promise<boolean> {
  const { runs } = job;
  return withCopy(runs, source, candidate.before, limited(job), async (copy) => {
    const base = (await runs.snapshots.take(copy.dir)).tree;
    await runs.snapshots.applyTo(copy.dir, source.path, candidate.before, state, (file) => !isSecretPath(file));
    return judge(runs, copy, { message: candidate.asked, must: job.pending.lesson!.must, reply, base }, job.model, () => limited(job));
  });
}

/** It must say no to the answer that failed and yes to the corrected or fixed one, or its word is worth nothing. */
export async function proven(job: Job, candidate: Candidate, source: Source): Promise<boolean> {
  const { pending } = job;
  const { proof } = pending;
  if (!proof.first) {
    if (await judgeKnown(job, candidate, source, candidate.firstEnd, candidate.reply)) return false;
    proof.first = true;
    save(job);
  }
  if (!proof.fixed) {
    let state = candidate.after;
    let reply = candidate.fixedReply ?? candidate.reply;
    if (candidate.kind === "correction") {
      const last = candidate.later.find((l) => l.n === Math.max(...pending.lesson!.corrections))!;
      state = last.to;
      reply = last.reply;
    }
    if (!(await judgeKnown(job, candidate, source, state, reply))) return false;
    proof.fixed = true;
    save(job);
  }
  return true;
}

/** One request repeated with these rules, then judged. */
export async function attempt(job: Try & { pending?: Pending }, source: Source, exam: Pick<Exam, "tree" | "message" | "must">, rules: string[]): Promise<boolean> {
  const { runs } = job;
  const signal = limited(job);
  const right = await withCopy(runs, source, exam.tree, signal, async (copy) => {
    const base = (await runs.snapshots.take(copy.dir)).tree;
    const { reply } = await rehearse(runs, copy, { message: exam.message, rules, model: job.model, signal });
    return judge(runs, copy, { message: exam.message, must: exam.must, reply, base }, job.model, () => limited(job));
  });
  syncModel(job);
  return right;
}

/** Old exams must still be passed with the new rule among the others. A failure is tried once more. */
export async function oldExamsPass(job: Job, rule: string, projectId: string): Promise<boolean> {
  const { runs, pending } = job;
  const exams = runs.learned.exams.all().filter((e) => e.projectId === projectId && !e.kind);
  for (const exam of exams.slice(0, OLD_EXAMS)) {
    const source = sourceOf(runs, exam.projectId);
    if (!source) continue;
    for (let seen = pending.exams[exam.ruleId] ?? 0; seen !== "passed"; seen = pending.exams[exam.ruleId]!) {
      if (seen >= 2) return false;
      let right: boolean;
      try {
        right = await attempt(job, source, exam, [rule, ...runs.learned.textFor(exam.projectId)]);
      } catch (err) {
        // Its old files are no longer saved: that exam cannot be taken.
        if (/not a (valid|tree)|bad (object|tree)|unable to read/i.test(String((err as Error).message))) break;
        throw err;
      }
      pending.exams[exam.ruleId] = right ? "passed" : seen + 1;
      save(job);
    }
  }
  return true;
}

/** Counts of the job the lesson came from and of the similar job, ready to measure. */
export function ownTries(pending: Pending): Counts {
  // Older saved practices held one boolean here.
  if (!Array.isArray(pending.without)) pending.without = [0, 0];
  return { with: pending.with, without: pending.without };
}
export function similarTries(pending: Pending): Counts {
  const saved = pending.similar;
  if (!saved || !Array.isArray(saved.with) || !Array.isArray(saved.without)) {
    pending.similar = { with: Array.isArray(saved?.with) ? saved!.with : [0, 0], without: [0, 0] };
  }
  return pending.similar as Counts;
}

/** One job earns the rule only when every try with it is right and every try without it is wrong. */
export async function earn(job: Job, source: Source, exam: Pick<Exam, "tree" | "message" | "must">, counts: Counts, rule: string, known: string[]): Promise<boolean> {
  while (counts.with[1] < TRIES) {
    if (counts.with[0] + (TRIES - counts.with[1]) < MIN_RIGHT) return false;
    const right = await attempt(job, source, exam, [rule, ...known]);
    counts.with[0] += Number(right);
    counts.with[1]++;
    save(job);
  }
  while (counts.without[1] < TRIES) {
    const right = await attempt(job, source, exam, known);
    counts.without[0] += Number(right);
    counts.without[1]++;
    save(job);
    if (counts.without[0] > 0) return false;
  }
  return counts.with[0] >= MIN_RIGHT && counts.without[0] === 0;
}

/** One job tried twice with a rule and twice without it, ready for a verdict. */
export async function measure(job: Job, source: Source, exam: Pick<Exam, "tree" | "message" | "must">, rule: string, known: string[]): Promise<Counts> {
  const counts: Counts = { with: [0, 0], without: [0, 0] };
  for (let i = 0; i < TRIES; i++) {
    counts.with[0] += Number(await attempt(job, source, exam, [rule, ...known]));
    counts.with[1]++;
  }
  for (let i = 0; i < TRIES; i++) {
    counts.without[0] += Number(await attempt(job, source, exam, known));
    counts.without[1]++;
  }
  return counts;
}

/** One try of a smaller form on a real job: the form lives in the copy and the lesson line is not in the message. */
async function formAttempt(job: Job, source: Source, exam: Pick<Exam, "tree" | "message" | "must">, draft: Rule, spec: FormSpec, known: string[]): Promise<boolean> {
  const { runs } = job;
  const signal = limited(job);
  return withCopy(runs, source, exam.tree, signal, async (copy) => {
    if (!writeForm(copy.dir, draft)) return false;
    const base = (await runs.snapshots.take(copy.dir)).tree;
    const form = { kind: spec.kind, text: spec.text, path: spec.path };
    const { reply } = await rehearse(runs, copy, { message: exam.message, rules: known, form, model: job.model, signal });
    if (!(await judge(runs, copy, { message: exam.message, must: exam.must, reply, base }, job.model, () => limited(job)))) return false;
    if (spec.kind !== "check") return true;
    const tmp = path.join(runs.store.dir, "tmp", "form-" + draft.id);
    fs.mkdirSync(tmp, { recursive: true });
    const box = { project: copy.dir, tmp, offline: true as const, hide: checkouts(source.path), ownSessions: true as const, low: true as const };
    const run = await runCheck({ box, command: "sh " + spec.path, timeoutMs: 30_000, signal });
    return run.exit === 0;
  });
}

/** A form is kept only when it earns the job on its own: right every try with it and no lesson line in the message. */
export async function formEarns(job: Job, source: Source, exam: Pick<Exam, "tree" | "message" | "must">, draft: Rule): Promise<boolean> {
  const spec = formOf(draft);
  if (!spec) return false;
  const known = job.runs.learned.textFor(source.projectId);
  for (let i = 0; i < TRIES; i++) if (!(await formAttempt(job, source, exam, draft, spec, known))) return false;
  return true;
}
