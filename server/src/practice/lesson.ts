// From one corrected session to a kept rule, or to nothing. Every claim that is saved was measured here, and every
// measurement is written down at once, so that a practice that is broken off goes on where it was.
import fs from "node:fs";
import type { Runs } from "../run/runs.ts";
import type { SessionRec } from "../types.ts";
import { redactSecrets } from "../project-memory.ts";
import { isSecretPath } from "../secret-files.ts";
import { uid } from "../util.ts";
import type { Candidate } from "./find.ts";
import { coachPrompt, diffText, readAnswer, type Lesson } from "./coach.ts";
import type { Exam } from "./exams.ts";
import { judge } from "./judge.ts";
import type { Pending, Rule } from "./learned.ts";
import { rehearse, withCopy, type Model, type Source } from "./rehearse.ts";

const HIS_WORDS = 300;
const OLD_EXAMS = 2;

export type Job = { runs: Runs; session: SessionRec; candidate: Candidate; model: Model; signal: AbortSignal; limitMs: number; pending: Pending };

/** Each practice run has its own time limit. */
const limited = (job: Job) => AbortSignal.any([job.signal, AbortSignal.timeout(job.limitMs)]);

const save = (job: Job) => job.runs.learned.keep(job.session.id, job.pending);

const sourceOf = (runs: Runs, projectId: string): Source | null => {
  const project = runs.store.getProject(projectId);
  return project && fs.existsSync(project.path) ? { projectId, path: fs.realpathSync(project.path) } : null;
};

async function coach(job: Job, source: Source): Promise<Lesson | null> {
  const { runs, candidate } = job;
  const signal = limited(job);
  const message = coachPrompt(candidate, await diffText(runs.snapshots, source.path, candidate.firstEnd, candidate.after));
  return withCopy(runs, source, candidate.after, signal, async (copy) => {
    const { reply } = await rehearse(runs, copy, { message, rules: [], bare: true, model: job.model, signal });
    return readAnswer(reply, candidate.later);
  });
}

/** The judge on an answer that is known: the files as `state` has them, put on a copy from before the request so
 *  that it looks like any other answer. */
async function judgeKnown(job: Job, source: Source, state: string, reply: string): Promise<boolean> {
  const { runs, candidate } = job;
  return withCopy(runs, source, candidate.before, limited(job), async (copy) => {
    const base = (await runs.snapshots.take(copy.dir)).tree;
    await runs.snapshots.applyTo(copy.dir, source.path, candidate.before, state, (file) => !isSecretPath(file));
    return judge(runs, copy, { message: candidate.asked, must: job.pending.lesson!.must, reply, base }, job.model, () => limited(job));
  });
}

/** It must say no to the answer the user corrected and yes to the corrected one, or its word is worth nothing. */
async function proven(job: Job, source: Source): Promise<boolean> {
  const { candidate, pending } = job;
  const { proof } = pending;
  if (!proof.first) {
    if (await judgeKnown(job, source, candidate.firstEnd, candidate.reply)) return false;
    proof.first = true;
    save(job);
  }
  if (!proof.fixed) {
    const last = candidate.later.find((l) => l.n === Math.max(...pending.lesson!.corrections))!;
    if (!(await judgeKnown(job, source, last.to, last.reply))) return false;
    proof.fixed = true;
    save(job);
  }
  return true;
}

/** One request repeated with these rules, then judged. */
async function attempt(job: Job, source: Source, exam: Pick<Exam, "tree" | "message" | "must">, rules: string[]): Promise<boolean> {
  const { runs } = job;
  const signal = limited(job);
  return withCopy(runs, source, exam.tree, signal, async (copy) => {
    const base = (await runs.snapshots.take(copy.dir)).tree;
    const { reply } = await rehearse(runs, copy, { message: exam.message, rules, model: job.model, signal });
    return judge(runs, copy, { message: exam.message, must: exam.must, reply, base }, job.model, () => limited(job));
  });
}

/** Old exams must still be passed with the new rule among the others. A failure is tried once more. */
async function oldExamsPass(job: Job, rule: string, projectId: string): Promise<boolean> {
  const { runs, pending } = job;
  const exams = runs.learned.exams.all().filter((e) => e.projectId === projectId);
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

export async function learnFrom(job: Job): Promise<void> {
  const { runs, session, candidate, pending } = job;
  const source = sourceOf(runs, session.projectId);
  if (!source) return;
  if (!pending.lesson) {
    const found = await coach(job, source);
    if (!found) return;
    pending.lesson = found;
    save(job);
  }
  const lesson = pending.lesson;
  if (!(await proven(job, source))) return;
  if (!pending.spent) {
    runs.learned.spend();
    pending.spent = true;
    save(job);
  }

  const known = runs.learned.textFor(source.projectId);
  const exam = { tree: candidate.before, message: candidate.asked, must: lesson.must };
  // Right twice, unless it is wrong twice first.
  while (pending.with[0] < 2 && pending.with[1] - pending.with[0] < 2) {
    const right = await attempt(job, source, exam, [lesson.rule, ...known]);
    pending.with = [pending.with[0] + Number(right), pending.with[1] + 1];
    save(job);
  }
  if (pending.with[0] < 2) return;
  if (pending.without === undefined) {
    pending.without = await attempt(job, source, exam, known);
    save(job);
  }
  // Right without the rule too: the rule is not what made the difference.
  if (pending.without) return;
  if (!(await oldExamsPass(job, lesson.rule, source.projectId))) return;

  job.signal.throwIfAborted();
  // He may have removed the project or the run while it was practised.
  if (!runs.store.getSession(session.id)) return;
  const said = candidate.later.filter((l) => lesson.corrections.includes(l.n)).map((l) => l.said).join(" / ");
  const words = (text: string) => redactSecrets(text).slice(0, HIS_WORDS);
  const rule: Rule = {
    id: uid("rule"), text: lesson.rule, projectId: source.projectId,
    // Written by a model from one project: it reaches others only when the user says so.
    ...(lesson.general ? { everywhere: "suggested" as const } : {}),
    from: { projectId: source.projectId, sessionId: session.id, title: session.title, asked: words(candidate.asked), said: words(said) },
    // The first real run counts as one wrong try without it.
    right: { with: pending.with, without: [0, 2] },
    at: Date.now(),
  };
  runs.learned.add(rule);
  runs.learned.exams.save({ ...exam, ruleId: rule.id, projectId: source.projectId, at: rule.at });
  runs.events.emit(session.id, "learned", { id: rule.id, text: rule.text, right: rule.right, general: lesson.general });
}
