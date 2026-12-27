// From one corrected session to a kept rule, or to nothing. Every claim that is saved was measured here, and every
// measurement is written down at once, so that a practice that is broken off goes on where it was.
import type { Runs } from "../run/runs.ts";
import { REMINDER } from "../run/prompt.ts";
import { redactSecrets } from "../project-memory.ts";
import { uid } from "../util.ts";
import type { Candidate } from "./find.ts";
import type { Exam } from "./exams.ts";
import type { Right, Rule } from "./learned.ts";
import { START_WEIGHT, TRIES, verdict, type Counts } from "./odds.ts";
import { ensureForm, formOf } from "./forms.ts";
import { buildManifest, computeEvalManifestSha, computeTextSha, saveManifest } from "./ahe-manifest.ts";
import { artifactKindOf, evaluateRrsiGate, recordRrsiAttempt, rejectedHashes } from "./rrsi-gate.ts";
import type { Model } from "./rehearse.ts";
import { remember, similarJob } from "./lesson-match.ts";
import {
  attempt, coach, earn, formEarns, measure, modelKey, oldExamsPass, ownTries, proven,
  resetCounts, save, similarTries, sourceOf, syncModel, type Job, type Try,
} from "./lesson-measure.ts";

export { similarJob };
export type { Job, Try };

const HIS_WORDS = 300;

/** An old rule tried again on its saved real job under a new model: it is trusted there only if it still helps. */
export async function retestRule(runs: Runs, rule: Rule, exam: Exam, model: Model, signal: AbortSignal, limitMs: number): Promise<"helps" | "hurts" | "none" | "gone"> {
  const source = sourceOf(runs, exam.projectId);
  if (!source) {
    runs.learned.retire(rule.id, "dropped", "Its saved job is gone, so it could not be tried again after the model changed.");
    return "gone";
  }
  const job: Try = { runs, model, signal, limitMs };
  const known = () => runs.learned.textFor(exam.projectId, rule.id);
  const counts: Counts = { with: [0, 0], without: [0, 0] };
  for (let i = 0; i < TRIES; i++) {
    const before = modelKey(model);
    const right = await attempt(job, source, exam, [rule.text, ...known()]);
    if (modelKey(model) !== before) resetCounts(counts);
    counts.with[0] += Number(right);
    counts.with[1]++;
  }
  for (let i = 0; i < TRIES; i++) {
    const before = modelKey(model);
    const right = await attempt(job, source, exam, known());
    if (modelKey(model) !== before) resetCounts(counts);
    counts.without[0] += Number(right);
    counts.without[1]++;
  }
  const said = verdict(counts);
  const on = model.model ?? "the new model";
  if (said === "helps") runs.learned.reproved(rule.id, model, Date.now(), counts);
  else if (said === "hurts") runs.learned.retire(rule.id, "dropped", "Tried again on " + on + ": the job was right without it and wrong with it.");
  else runs.learned.retire(rule.id, "dropped", "Tried again on " + on + ": it no longer helped.");
  return said;
}

/** The candidate an unfinished practice was working on. */
function resumeCandidate(job: Job): Candidate | undefined {
  const { pending, candidates } = job;
  // A practice saved before lessons had a turn was about the first request and a correction.
  if (pending.turn === undefined) return candidates.find((c) => c.turn === 1 && c.kind === "correction") ?? candidates[0];
  return candidates.find((c) => c.turn === pending.turn && (!pending.kind || c.kind === pending.kind)) ?? candidates.find((c) => c.turn === pending.turn);
}

function clearAttempt(job: Job): void {
  const { pending } = job;
  delete pending.lesson;
  delete pending.near;
  delete pending.turn;
  delete pending.kind;
  pending.proof = {};
  save(job);
}

export async function learnFrom(job: Job): Promise<Rule | null | undefined> {
  const { runs, session, pending } = job;
  const source = sourceOf(runs, session.projectId);
  if (!source) return undefined;
  let candidate: Candidate | undefined;
  let similar: Exam | undefined;
  if (!pending.lesson) {
    const list = pending.turn === undefined ? job.candidates : job.candidates.filter((c) => c.turn === pending.turn && (!pending.kind || c.kind === pending.kind));
    for (const c of list) {
      const found = await coach(job, c, source);
      if (!found) continue;
      remember(job, c, source.projectId, found.must);
      pending.turn = c.turn;
      pending.kind = c.kind;
      pending.lesson = found;
      save(job);
      syncModel(job);
      const near = similarJob(job, c, source.projectId, found.rule);
      if (!near) {
        clearAttempt(job);
        continue;
      }
      pending.near = near.ruleId;
      save(job);
      if (!(await proven(job, c, source))) {
        clearAttempt(job);
        continue;
      }
      candidate = c;
      similar = near;
      break;
    }
  } else {
    candidate = resumeCandidate(job);
    if (!candidate) return null;
    syncModel(job);
    similar = pending.near
      ? runs.learned.exams.jobs().find((e) => e.ruleId === pending.near)
      : similarJob(job, candidate, source.projectId, pending.lesson.rule);
    if (!similar) return null;
    if (!pending.near) {
      pending.near = similar.ruleId;
      save(job);
    }
    if (!(await proven(job, candidate, source))) return null;
  }
  if (!candidate || !pending.lesson || !similar) return null;
  const lesson = pending.lesson;
  if (!pending.spent) {
    runs.learned.spend();
    pending.spent = true;
    save(job);
  }

  const exam = { tree: candidate.before, message: candidate.asked, must: lesson.must };
  const near = { tree: similar.tree, message: similar.message, must: similar.must };
  // Rules used on the job that then went wrong are tried again on it: a rule that hurt it drops itself.
  for (const id of runs.learned.usedIn(session.id)) {
    const rule = runs.learned.find(id);
    if (!rule) continue;
    const counts = await measure(job, source, exam, rule.text, runs.learned.textFor(source.projectId, rule.id));
    const said = verdict(counts);
    if (said === "hurts") runs.learned.retire(rule.id, "dropped", "Used on a job that then went wrong: tried again, the job was right without it and wrong with it.");
    else if (said === "helps") runs.learned.rise(rule.id);
    else runs.learned.fall(rule.id);
  }
  runs.learned.clearUse(session.id);
  const known = runs.learned.textFor(source.projectId);
  // It must make the difference on its own job and on a similar job, or it is not kept.
  if (!(await earn(job, source, exam, ownTries(pending), lesson.rule, known))) return null;
  if (!(await earn(job, source, near, similarTries(pending), lesson.rule, known))) return null;
  if (!(await oldExamsPass(job, lesson.rule, source.projectId))) return null;

  job.signal.throwIfAborted();
  // He may have removed the project or the run while it was practised.
  if (!runs.store.getSession(session.id)) return undefined;
  const said = candidate.kind === "repair"
    ? "a check failed and the same check passed after the fix"
    : candidate.later.filter((l) => lesson.corrections.includes(l.n)).map((l) => l.said).join(" / ");
  const words = (text: string) => redactSecrets(text).slice(0, HIS_WORDS);
  const own = ownTries(pending);
  const sim = similarTries(pending);
  const plus = (a: Right, b: Right): Right => [a[0] + b[0], a[1] + b[1]];
  const now = Date.now();
  const projectName = runs.store.getProject(source.projectId)?.name ?? source.projectId;
  const base: Rule = {
    id: uid("rule"), text: lesson.rule, projectId: source.projectId,
    // Written by a model from one project: it reaches others only when the user says so.
    ...(lesson.general ? { everywhere: "suggested" as const } : {}),
    provedIn: [{ projectId: source.projectId, name: projectName }],
    from: { projectId: source.projectId, sessionId: session.id, title: session.title, asked: words(candidate.asked), said: words(said) },
    right: { with: plus(own.with, sim.with), without: plus(own.without, sim.without) },
    at: now,
    ...(job.model.model ? { model: job.model.model } : {}),
    ...(job.model.connection ? { connection: job.model.connection } : {}),
    weight: START_WEIGHT,
    usedAt: now,
  };
  // The smallest thing that holds it is tried on the real job: only when it does at least as well as the line,
  // without the line in the message, is the lesson turned into that form. Otherwise it stays a lesson.
  const draft: Rule = lesson.form !== "lesson" && lesson.formText ? { ...base, form: lesson.form, formText: lesson.formText } : base;
  const spec = formOf(draft);
  const keptForm = spec && (await formEarns(job, source, exam, draft)) ? spec : null;
  const rule: Rule = keptForm ? { ...base, form: keptForm.kind, formText: draft.formText, formPath: keptForm.path } : base;
  const kind = artifactKindOf(rule.form);
  const evalSha = computeEvalManifestSha([{ sessionId: session.id, asked: candidate.asked, must: lesson.must }]);
  const manifest = buildManifest({
    projectId: source.projectId,
    artifact_kind: kind,
    title: rule.text.slice(0, 120),
    proposal: rule.text,
    ...(rule.formText ? { command: rule.formText } : {}),
    target_traces: [session.id],
    expected_flips: [{ trace_id: session.id, before: "fail", after: "pass", ...(rule.formText ? { check: rule.formText } : {}) }],
    eval_manifest_sha256: evalSha,
    revert_target: { kind, ...(rule.formPath ? { path: rule.formPath } : {}), rule_id: rule.id },
    now,
  });
  const blocked = [...rejectedHashes(runs.store.dir)];
  const withRate = rule.right.with[1] ? rule.right.with[0] / rule.right.with[1] : 0;
  const withoutRate = rule.right.without[1] ? rule.right.without[0] / rule.right.without[1] : 0;
  const textHash = computeTextSha(rule.text);
  const formTextHash = rule.formText ? computeTextSha(rule.formText) : undefined;
  const gate = evaluateRrsiGate(
    manifest,
    { baselinePassRate: withoutRate, candidatePassRate: withRate, trials: Math.max(rule.right.with[1], 2), guardedRegressions: 0, baselineTokens: 0, candidateTokens: 0, reminderChars: REMINDER.length },
    { iteration: 0, stallCount: 0, historyHashes: blocked, lockedEvalSha: evalSha },
  );
  recordRrsiAttempt(runs.store.dir, {
    at: now, diff_sha256: manifest.diff_sha256, text_sha256: textHash,
    ...(formTextHash ? { form_text_sha256: formTextHash } : {}),
    manifest_id: manifest.id, rule_id: rule.id, verdict: gate.accepted ? "accepted" : "rejected", reasons: gate.reasons,
  });
  if (!gate.accepted || blocked.includes(textHash) || (formTextHash && blocked.includes(formTextHash))) return null;
  const kept = runs.learned.add(rule);
  if (!kept) return null;
  saveManifest(runs.store.dir, { ...manifest, revert_target: { kind, ...(kept.formPath ? { path: kept.formPath } : {}), rule_id: kept.id } });
  if (kept.form && kept.form !== "lesson") {
    const ids = new Set([source.projectId, ...(kept.provedIn ?? []).map((p) => p.projectId), ...(kept.projectId ? [kept.projectId] : [])]);
    for (const id of ids) {
      const project = runs.store.getProject(id);
      if (project) ensureForm(project.path, kept);
    }
  }
  runs.learned.exams.save({ ...exam, ruleId: kept.id, projectId: source.projectId, at: kept.at });
  runs.events.emit(session.id, "learned", { id: kept.id, text: kept.text, right: kept.right, general: lesson.general, ...(kept.form ? { form: kept.form } : {}), ...(kept.model ? { model: kept.model } : {}) });
  return kept;
}
