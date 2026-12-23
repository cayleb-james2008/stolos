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
import type { Pending, Right, Rule } from "./learned.ts";
import { MIN_RIGHT, TRIES, type Counts } from "./odds.ts";
import { tokens } from "../picker.ts";
import { rehearse, withCopy, type Model, type Source } from "./rehearse.ts";

const HIS_WORDS = 300;
const OLD_EXAMS = 2;

export type Job = { runs: Runs; session: SessionRec; candidates: Candidate[]; model: Model; signal: AbortSignal; limitMs: number; pending: Pending };

/** Each practice run has its own time limit. */
const limited = (job: Job) => AbortSignal.any([job.signal, AbortSignal.timeout(job.limitMs)]);

const save = (job: Job) => job.runs.learned.keep(job.session.id, job.pending);

const sourceOf = (runs: Runs, projectId: string): Source | null => {
  const project = runs.store.getProject(projectId);
  return project && fs.existsSync(project.path) ? { projectId, path: fs.realpathSync(project.path) } : null;
};

async function coach(job: Job, candidate: Candidate, source: Source): Promise<Lesson | null> {
  const { runs } = job;
  const signal = limited(job);
  const message = coachPrompt(candidate, await diffText(runs.snapshots, source.path, candidate.firstEnd, candidate.after));
  return withCopy(runs, source, candidate.after, signal, async (copy) => {
    const { reply } = await rehearse(runs, copy, { message, rules: [], bare: true, model: job.model, signal });
    return readAnswer(reply, candidate.later, candidate.kind);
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
async function proven(job: Job, candidate: Candidate, source: Source): Promise<boolean> {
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
async function attempt(job: Job, source: Source, exam: Pick<Exam, "tree" | "message" | "must">, rules: string[]): Promise<boolean> {
  const { runs } = job;
  const signal = limited(job);
  return withCopy(runs, source, exam.tree, signal, async (copy) => {
    const base = (await runs.snapshots.take(copy.dir)).tree;
    const { reply } = await rehearse(runs, copy, { message: exam.message, rules, model: job.model, signal });
    return judge(runs, copy, { message: exam.message, must: exam.must, reply, base }, job.model, () => limited(job));
  });
}

/** How close two requests are: shared meaningful words over all of theirs. */
function closeness(a: string, b: string): { shared: number; score: number } {
  const left = new Set(tokens(a));
  const right = new Set(tokens(b));
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  const union = left.size + right.size - shared;
  return { shared, score: union ? shared / union : 0 };
}

/** The closest earlier job of this project that is not the one this lesson came from. */
function similarJob(job: Job, candidate: Candidate, projectId: string): Exam | undefined {
  const jobs = job.runs.learned.exams.jobs().filter((e) =>
    e.projectId === projectId && !(e.sessionId === job.session.id && e.turn === candidate.turn));
  let best: { exam: Exam; score: number } | undefined;
  for (const exam of jobs) {
    const { shared, score } = closeness(candidate.asked, exam.message);
    if (shared === 0 || score < 0.25) continue;
    if (!best || score > best.score) best = { exam, score };
  }
  return best?.exam;
}

/** The job exam remembered for a coached candidate, so a later lesson can be tried on it. */
function remember(job: Job, candidate: Candidate, projectId: string, must: string): void {
  const key = [job.session.id, candidate.turn, candidate.kind].join("-").replace(/[^A-Za-z0-9_-]+/g, "_");
  job.runs.learned.exams.saveJob({
    ruleId: "job_" + key, projectId, message: candidate.asked, tree: candidate.before,
    must, at: Date.now(), sessionId: job.session.id, turn: candidate.turn,
  });
}

/** Old exams must still be passed with the new rule among the others. A failure is tried once more. */
async function oldExamsPass(job: Job, rule: string, projectId: string): Promise<boolean> {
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
function ownTries(pending: Pending): Counts {
  // Older saved practices held one boolean here.
  if (!Array.isArray(pending.without)) pending.without = [0, 0];
  return { with: pending.with, without: pending.without };
}
function similarTries(pending: Pending): Counts {
  const saved = pending.similar;
  if (!saved || !Array.isArray(saved.with) || !Array.isArray(saved.without)) {
    pending.similar = { with: Array.isArray(saved?.with) ? saved!.with : [0, 0], without: [0, 0] };
  }
  return pending.similar as Counts;
}

/** One job earns the rule only when every try with it is right and every try without it is wrong. */
async function earn(job: Job, source: Source, exam: Pick<Exam, "tree" | "message" | "must">, counts: Counts, rule: string, known: string[]): Promise<boolean> {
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

/** The candidate an unfinished practice was working on. */
function resumeCandidate(job: Job): Candidate | undefined {
  const { pending, candidates } = job;
  // A practice saved before lessons had a turn was about the first request and a correction.
  if (pending.turn === undefined) return candidates.find((c) => c.turn === 1 && c.kind === "correction") ?? candidates[0];
  return candidates.find((c) => c.turn === pending.turn && (!pending.kind || c.kind === pending.kind)) ?? candidates.find((c) => c.turn === pending.turn);
}

export async function learnFrom(job: Job): Promise<void> {
  const { runs, session, pending } = job;
  const source = sourceOf(runs, session.projectId);
  if (!source) return;
  let candidate: Candidate | undefined;
  if (!pending.lesson) {
    const list = pending.turn === undefined ? job.candidates : job.candidates.filter((c) => c.turn === pending.turn && (!pending.kind || c.kind === pending.kind));
    for (const c of list) {
      const found = await coach(job, c, source);
      if (found) {
        remember(job, c, source.projectId, found.must);
        candidate = c;
        pending.turn = c.turn;
        pending.kind = c.kind;
        pending.lesson = found;
        save(job);
        break;
      }
    }
  } else candidate = resumeCandidate(job);
  if (!candidate || !pending.lesson) return;
  const lesson = pending.lesson;
  const similar = pending.near
    ? runs.learned.exams.jobs().find((e) => e.ruleId === pending.near)
    : similarJob(job, candidate, source.projectId);
  if (!similar) return;
  if (!pending.near) {
    pending.near = similar.ruleId;
    save(job);
  }
  if (!(await proven(job, candidate, source))) return;
  if (!pending.spent) {
    runs.learned.spend();
    pending.spent = true;
    save(job);
  }

  const known = runs.learned.textFor(source.projectId);
  const exam = { tree: candidate.before, message: candidate.asked, must: lesson.must };
  const near = { tree: similar.tree, message: similar.message, must: similar.must };
  // It must make the difference on its own job and on a similar job, or it is not kept.
  if (!(await earn(job, source, exam, ownTries(pending), lesson.rule, known))) return;
  if (!(await earn(job, source, near, similarTries(pending), lesson.rule, known))) return;
  if (!(await oldExamsPass(job, lesson.rule, source.projectId))) return;

  job.signal.throwIfAborted();
  // He may have removed the project or the run while it was practised.
  if (!runs.store.getSession(session.id)) return;
  const said = candidate.kind === "repair"
    ? "a check failed and the same check passed after the fix"
    : candidate.later.filter((l) => lesson.corrections.includes(l.n)).map((l) => l.said).join(" / ");
  const words = (text: string) => redactSecrets(text).slice(0, HIS_WORDS);
  const own = ownTries(pending);
  const sim = similarTries(pending);
  const plus = (a: Right, b: Right): Right => [a[0] + b[0], a[1] + b[1]];
  const rule: Rule = {
    id: uid("rule"), text: lesson.rule, projectId: source.projectId,
    // Written by a model from one project: it reaches others only when the user says so.
    ...(lesson.general ? { everywhere: "suggested" as const } : {}),
    from: { projectId: source.projectId, sessionId: session.id, title: session.title, asked: words(candidate.asked), said: words(said) },
    right: { with: plus(own.with, sim.with), without: plus(own.without, sim.without) },
    at: Date.now(),
  };
  const kept = runs.learned.add(rule);
  runs.learned.exams.save({ ...exam, ruleId: kept.id, projectId: source.projectId, at: kept.at });
  runs.events.emit(session.id, "learned", { id: kept.id, text: kept.text, right: kept.right, general: lesson.general });
}
