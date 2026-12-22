// The exam of each kept rule: the first request, the files as they were before it, and what an answer must meet.
// A new rule is only kept when the old exams are still passed.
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
};

const KEPT = 5;
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export class Exams {
  private root: string;

  constructor(dir: string) {
    this.root = path.join(dir, "exams");
  }

  save(exam: Exam): void {
    const folder = path.join(this.root, exam.ruleId);
    ensurePrivateDir(folder);
    writePrivateFileSync(path.join(folder, "exam.json"), JSON.stringify(exam));
    for (const old of this.all().slice(KEPT)) this.remove(old.ruleId);
  }

  /** Newest first. One that cannot be read is left out. */
  all(): Exam[] {
    let ids: string[] = [];
    try {
      ids = fs.readdirSync(this.root);
    } catch {
      return [];
    }
    return ids.flatMap((id) => {
      try {
        const exam = JSON.parse(fs.readFileSync(path.join(this.root, id, "exam.json"), "utf8")) as Exam;
        return typeof exam.must === "string" ? [{ ...exam, ruleId: id }] : [];
      } catch {
        return [];
      }
    }).sort((a, b) => b.at - a.at);
  }

  /** The snapshots of this project that exams still need. */
  trees(projectId: string): string[] {
    return this.all().filter((e) => e.projectId === projectId).map((e) => e.tree);
  }

  remove(ruleId: string): void {
    if (SAFE_ID.test(ruleId)) fs.rmSync(path.join(this.root, ruleId), { recursive: true, force: true });
  }
}
