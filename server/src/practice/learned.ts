// What Stolos learned from his corrections: the rules, which sessions were looked at, how far an unfinished practice
// got, and what practice cost each day.
import fs from "node:fs";
import path from "node:path";
import { writePrivateFileSync } from "../util.ts";
import { Exams } from "./exams.ts";
import type { Lesson } from "./coach.ts";

/** [times right, times tried] */
export type Right = [number, number];
export type Rule = {
  id: string;
  text: string;
  /** null: for every project, because the user said so. */
  projectId: string | null;
  /** The coach thinks it holds everywhere; until the user agrees it stays in its project. */
  everywhere?: "suggested";
  from: { projectId: string; sessionId: string; title: string; asked: string; said: string };
  right: { with: Right; without: Right };
  at: number;
};
/** An unfinished practice of a session at a number of turns: everything measured so far. */
export type Pending = {
  turns: number;
  /** Real errors. Being interrupted by the user is none. */
  errors: number;
  /** Already counted as one of the day's sessions. */
  spent: boolean;
  lesson?: Lesson;
  /** The judge said no to the corrected answer, and yes to the one after the corrections. */
  proof: { first?: boolean; fixed?: boolean };
  /** With the rule: [times right, times tried]. Without it: whether the one try was right. */
  with: Right;
  without?: boolean;
  /** Old exams: "passed", or how often failed. */
  exams: Record<string, "passed" | number>;
};
export type Cost = { sessions: number; tokens: number };
type Data = { version: 1; rules: Rule[]; judged: Record<string, number>; days: Record<string, Cost>; pending: Record<string, Pending> };

/** At most this many rules reach an agent: of its project, and general ones. */
const OF_PROJECT = 12;
const GENERAL = 8;
const DAYS_KEPT = 30;

const day = () => new Date().toLocaleDateString("sv-SE");

export class Learned {
  readonly exams: Exams;
  private file: string;
  private data: Data = { version: 1, rules: [], judged: {}, days: {}, pending: {} };
  onChange: () => void = () => {};

  constructor(dir: string) {
    this.file = path.join(dir, "learned.json");
    this.exams = new Exams(dir);
    let text: string;
    try {
      text = fs.readFileSync(this.file, "utf8");
    } catch (err) {
      // Unreadable must not turn into "nothing learned" and then be written over.
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      return;
    }
    try {
      const read = JSON.parse(text) as Data;
      if (read.version !== 1 || !Array.isArray(read.rules)) throw new Error("not ours");
      this.data = { ...this.data, ...read };
    } catch {
      fs.renameSync(this.file, this.file + ".corrupt-" + Date.now());
    }
  }

  private save(): void {
    writePrivateFileSync(this.file + ".tmp", JSON.stringify(this.data, null, 2));
    fs.renameSync(this.file + ".tmp", this.file);
  }

  /** Newest first. */
  rules(): Rule[] {
    return this.data.rules.toReversed();
  }

  textFor(projectId: string): string[] {
    const newest = this.rules();
    const mine = newest.filter((r) => r.projectId === projectId).slice(0, OF_PROJECT);
    const general = newest.filter((r) => r.projectId === null).slice(0, GENERAL);
    return [...mine, ...general].map((r) => r.text);
  }

  add(rule: Rule): void {
    this.data.rules.push(rule);
    this.save();
    this.onChange();
  }

  forget(id: string): boolean {
    const rules = this.data.rules.filter((r) => r.id !== id);
    if (rules.length === this.data.rules.length) return false;
    this.data.rules = rules;
    this.save();
    this.exams.remove(id);
    this.onChange();
    return true;
  }

  /** The user says it holds everywhere. */
  everywhere(id: string): boolean {
    const rule = this.data.rules.find((r) => r.id === id);
    if (!rule) return false;
    rule.projectId = null;
    delete rule.everywhere;
    this.save();
    this.onChange();
    return true;
  }

  /** A rule the user made general outlives its project. */
  dropProject(projectId: string): void {
    for (const rule of this.data.rules.filter((r) => r.projectId === projectId)) this.forget(rule.id);
  }

  /** The number of turns a session had when it was last looked at to the end. */
  judged(sessionId: string): number | undefined {
    return this.data.judged[sessionId];
  }

  /** The unfinished practice of this session, if it has not moved on since. */
  unfinished(sessionId: string, turns: number): Pending | undefined {
    const found = this.data.pending[sessionId];
    return found?.turns === turns ? found : undefined;
  }

  keep(sessionId: string, pending: Pending): void {
    this.data.pending[sessionId] = pending;
    this.save();
  }

  finish(sessionId: string, turns: number): void {
    this.data.judged[sessionId] = turns;
    delete this.data.pending[sessionId];
    this.save();
  }

  dropSession(sessionId: string): void {
    if (!this.data.pending[sessionId]) return;
    delete this.data.pending[sessionId];
    this.save();
  }

  today(): Cost {
    return { ...(this.data.days[day()] ?? { sessions: 0, tokens: 0 }) };
  }

  private cost(more: Partial<Cost>): void {
    const now = this.today();
    this.data.days[day()] = { sessions: now.sessions + (more.sessions ?? 0), tokens: now.tokens + (more.tokens ?? 0) };
    this.data.days = Object.fromEntries(Object.entries(this.data.days).sort().slice(-DAYS_KEPT));
    this.save();
  }

  spend(): void {
    this.cost({ sessions: 1 });
  }

  addTokens(tokens: number): void {
    if (tokens > 0) this.cost({ tokens });
  }
}
