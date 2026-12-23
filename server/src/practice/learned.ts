// What Stolos learned from his corrections and proved fixes: the rules, which sessions were looked at, how far an
// unfinished practice got, and what practice cost each day.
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
  /** Which request of the session this unfinished practice is for. */
  turn?: number;
  kind?: "correction" | "repair";
  lesson?: Lesson;
  /** The judge said no to the corrected answer, and yes to the one after the corrections. */
  proof: { first?: boolean; fixed?: boolean };
  /** Own job, and a similar job, each [times right, times tried] with the rule and without it. */
  with: Right;
  without?: Right;
  /** The saved job exam tried as the similar job. */
  near?: string;
  similar?: { with: Right; without?: Right };
  /** Old exams: "passed", or how often failed. */
  exams: Record<string, "passed" | number>;
};
export type Cost = { sessions: number; tokens: number };
type Data = { version: 1; rules: Rule[]; judged: Record<string, number>; days: Record<string, Cost>; pending: Record<string, Pending> };

/** At most this many rules reach an agent: of its project, and general ones. */
const OF_PROJECT = 12;
const GENERAL = 8;
const DAYS_KEPT = 30;
const LINE_MAX = 240;

const day = () => new Date().toLocaleDateString("sv-SE");

const STOP = new Set(["a", "an", "the", "and", "or", "to", "of", "in", "on", "at", "for", "is", "are", "be", "it", "this", "that", "with", "as", "by", "from", "not", "do", "does", "never", "always", "use", "using", "used", "write", "written"]);
const wordList = (text: string): string[] => {
  const all = text.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w));
  return all.length ? all : text.toLowerCase().split(/\s+/).filter(Boolean);
};
const words = (text: string): Set<string> => new Set(wordList(text));
const sameThing = (a: string, b: string): boolean => {
  const na = a.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, " ").trim();
  const nb = b.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, " ").trim();
  if (!na || !nb) return false;
  if (na === nb) return true;
  if ((na.includes(nb) || nb.includes(na)) && Math.min(na.length, nb.length) >= 8) return true;
  const la = wordList(a);
  const lb = wordList(b);
  if (la.length >= 2 && lb.length >= 2 && la[0] === lb[0] && la[1] === lb[1]) return true;
  const wa = words(a);
  const wb = words(b);
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  const union = wa.size + wb.size - common;
  return union > 0 && common / union >= 0.5;
};
const clauses = (text: string): string[] => text.split(/\s*;\s*|(?<=\.)\s+|,\s+(?=[a-z])/).map((c) => c.trim()).filter(Boolean);
/** One better line that holds what both said, without saying the same thing twice. */
function mergeText(a: string, b: string): string {
  if (a.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === b.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()) return a;
  const out: { text: string; words: Set<string> }[] = [];
  const seen = new Set<string>();
  for (const clause of [...clauses(a), ...clauses(b)]) {
    const w = words(clause);
    if (!w.size) continue;
    let covered = 0;
    for (const word of w) if (seen.has(word)) covered++;
    if (covered / w.size >= 0.7) continue;
    out.push({ text: clause, words: w });
    for (const word of w) seen.add(word);
  }
  if (!out.length) return a.length >= b.length ? a : b;
  let merged = out.map((c) => c.text).join("; ").slice(0, LINE_MAX);
  if (!merged) merged = a.length >= b.length ? a : b;
  return merged.slice(0, LINE_MAX);
}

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

  /** Another kept lesson on the same thing in the same place, if there is one. */
  private sibling(rule: Pick<Rule, "text" | "projectId">): Rule | undefined {
    return this.data.rules.find((r) => r.projectId === rule.projectId && sameThing(r.text, rule.text));
  }

  /** Adds one lesson. A lesson on the same thing merges into the kept one instead of piling up. */
  add(rule: Rule): Rule {
    const sibling = this.sibling(rule);
    if (sibling) {
      const text = mergeText(sibling.text, rule.text);
      if (text !== sibling.text) this.edit(sibling.id, { text });
      return this.data.rules.find((r) => r.id === sibling.id) ?? sibling;
    }
    this.data.rules.push(rule);
    this.save();
    this.onChange();
    return rule;
  }

  /** Changes one entry only. Every other lesson stays exactly as it was. */
  edit(id: string, patch: Partial<Pick<Rule, "text" | "projectId" | "everywhere" | "right" | "from">>): boolean {
    const rule = this.data.rules.find((r) => r.id === id);
    if (!rule) return false;
    Object.assign(rule, patch);
    this.save();
    this.onChange();
    return true;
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
