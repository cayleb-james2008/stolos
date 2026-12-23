// The exam of each kept rule: the first request, the files as they were before it, and what an answer must meet.
// A new rule is only kept when the old exams are still passed. Past jobs are kept the same way so a new lesson
// can be tried on a similar job from his real work.
import fs from "node:fs";
import path from "node:path";
import { ensurePrivateDir, writePrivateFileSync } from "../util.ts";

export type Exam = {
  ruleId: string;
  projectId: string;
  /** His first request, whole. */
  message: string;
  /** The snapshot of the files as they were before it. */
  tree: string;
  must: string;
  at: number;
  /** A past job remembered for testing a later lesson, not a kept rule's exam. */
  kind?: "job";
  sessionId?: string;
  turn?: number;
};

const KEPT = 5;
const JOBS_PER_PROJECT = 20;
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export class Exams {
  private root: string;
  private jobRoot: string;

  constructor(dir: string) {
    this.root = path.join(dir, "exams");
    this.jobRoot = path.join(dir, "jobs");
  }

  save(exam: Exam): void {
    const folder = path.join(this.root, exam.ruleId);
    ensurePrivateDir(folder);
    writePrivateFileSync(path.join(folder, "exam.json"), JSON.stringify(exam));
    for (const old of this.all().slice(KEPT)) this.remove(old.ruleId);
  }

  /** Remembers a real job so a later lesson can be tried on it as a similar job. */
  saveJob(job: Exam): void {
    const folder = path.join(this.jobRoot, job.ruleId);
    ensurePrivateDir(folder);
    writePrivateFileSync(path.join(folder, "exam.json"), JSON.stringify({ ...job, kind: "job" }));
    const mine = this.jobs().filter((e) => e.projectId === job.projectId);
    for (const old of mine.slice(JOBS_PER_PROJECT)) this.remove(old.ruleId);
  }

  /** Newest first. One that cannot be read is left out. */
  all(): Exam[] {
    return this.read(this.root);
  }

  /** Saved past jobs, newest first. */
  jobs(): Exam[] {
    return this.read(this.jobRoot);
  }

  private read(root: string): Exam[] {
    let ids: string[] = [];
    try {
      ids = fs.readdirSync(root);
    } catch {
      return [];
    }
    return ids.flatMap((id) => {
      try {
        const exam = JSON.parse(fs.readFileSync(path.join(root, id, "exam.json"), "utf8")) as Exam;
        return typeof exam.must === "string" ? [{ ...exam, ruleId: id }] : [];
      } catch {
        return [];
      }
    }).sort((a, b) => b.at - a.at);
  }

  /** The snapshots of this project that exams and saved jobs still need. */
  trees(projectId: string): string[] {
    return [...this.all(), ...this.jobs()].filter((e) => e.projectId === projectId).map((e) => e.tree);
  }

  remove(ruleId: string): void {
    if (!SAFE_ID.test(ruleId)) return;
    fs.rmSync(path.join(this.root, ruleId), { recursive: true, force: true });
    fs.rmSync(path.join(this.jobRoot, ruleId), { recursive: true, force: true });
  }
}
