// Matching a lesson's candidate request against earlier saved job exams of the same project.
import type { Candidate } from "./find.ts";
import type { Exam } from "./exams.ts";
import { conceptsOf, tokens } from "../picker-text.ts";
import type { Job } from "./lesson-measure.ts";

/** How close two requests are: shared non-stop stemmed words plus concept overlap. */
export function closeness(a: string, b: string): { sharedWords: number; shared: number; score: number } {
  const leftWords = new Set(tokens(a));
  const rightWords = new Set(tokens(b));
  let sharedWords = 0;
  for (const word of leftWords) if (rightWords.has(word)) sharedWords++;
  const leftAll = new Set<string>(leftWords);
  const rightAll = new Set<string>(rightWords);
  for (const word of leftWords) for (const c of conceptsOf(word)) leftAll.add("c:" + c);
  for (const word of rightWords) for (const c of conceptsOf(word)) rightAll.add("c:" + c);
  let shared = 0;
  for (const key of leftAll) if (rightAll.has(key)) shared++;
  const union = leftAll.size + rightAll.size - shared;
  return { sharedWords, shared, score: union ? shared / union : 0 };
}

/** The closest earlier job of this project that is not the one this lesson came from. */
export function similarJob(job: Job, candidate: Candidate, projectId: string, rule?: string): Exam | undefined {
  const jobs = job.runs.learned.exams.jobs().filter((e) =>
    e.projectId === projectId && !(e.sessionId === job.session.id && e.turn === candidate.turn));
  let best: { exam: Exam; score: number; sharedWords: number } | undefined;
  for (const exam of jobs) {
    const base = closeness(candidate.asked, exam.message);
    const withRule = rule ? closeness(candidate.asked + " " + rule, exam.message) : base;
    const sharedWords = withRule.sharedWords;
    // Reject unrelated jobs with zero non-stop stemmed word overlap.
    if (sharedWords === 0) continue;
    const score = Math.max(base.score, withRule.score);
    if (!((sharedWords >= 1 && score >= 0.15) || sharedWords >= 2)) continue;
    if (!best || score > best.score || (score === best.score && sharedWords > best.sharedWords)) {
      best = { exam, score, sharedWords };
    }
  }
  return best?.exam;
}

/** The job exam remembered for a coached candidate, so a later lesson can be tried on it. */
export function remember(job: Job, candidate: Candidate, projectId: string, must: string): void {
  const key = [job.session.id, candidate.turn, candidate.kind].join("-").replace(/[^A-Za-z0-9_-]+/g, "_");
  job.runs.learned.exams.saveJob({
    ruleId: "job_" + key, projectId, message: candidate.asked, tree: candidate.before,
    must, at: Date.now(), sessionId: job.session.id, turn: candidate.turn,
  });
}
