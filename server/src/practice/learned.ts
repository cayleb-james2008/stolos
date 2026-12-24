// What Stolos learned from his corrections and proved fixes: the rules, which sessions were looked at, how far an
// unfinished practice got, and what practice cost each day.
import fs from "node:fs";
import path from "node:path";
import { writePrivateFileSync } from "../util.ts";
import { Exams } from "./exams.ts";
import type { Model } from "./rehearse.ts";
import { mergeText, sameThing } from "./same.ts";
import { decayed, FADE_BELOW, FADING_AT, MAX_WEIGHT, START_WEIGHT } from "./odds.ts";
import { formOf, removeForm } from "./forms.ts";
import type { Cost, Last, Pending, Proved, Retired, Right, Rule } from "./types.ts";

export type { Cost, Last, Pending, Retired, Right, Rule };

type Use = { ids: string[]; at: number };
type Data = {
  version: 1; rules: Rule[]; retired: Retired[]; uses: Record<string, Use>;
  judged: Record<string, number>; days: Record<string, Cost>; pending: Record<string, Pending>; last?: Last;
};

/** At most this many rules reach an agent: of its project, and general ones. */
const OF_PROJECT = 12;
const GENERAL = 8;
const DAYS_KEPT = 30;
const DAY_MS = 86_400_000;

const day = () => new Date().toLocaleDateString("sv-SE");

export class Learned {
  readonly exams: Exams;
  private file: string;
  private data: Data = { version: 1, rules: [], retired: [], uses: {}, judged: {}, days: {}, pending: {} };
  onChange: () => void = () => {};
  /** Where a project folder is, for taking away a check, skill or tool when its lesson is dropped. */
  projectDir: (projectId: string) => string | null = () => null;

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
      const read = JSON.parse(text) as Partial<Data>;
      if (read.version !== 1 || !Array.isArray(read.rules)) throw new Error("not ours");
      this.data = {
        ...this.data,
        ...read,
        retired: Array.isArray(read.retired) ? read.retired : [],
        uses: read.uses && typeof read.uses === "object" ? read.uses : {},
      } as Data;
    } catch {
      fs.renameSync(this.file, this.file + ".corrupt-" + Date.now());
    }
  }

  private save(): void {
    writePrivateFileSync(this.file + ".tmp", JSON.stringify(this.data, null, 2));
    fs.renameSync(this.file + ".tmp", this.file);
  }

  private weightOf(rule: Rule, now = Date.now()): number {
    const weight = rule.weight ?? START_WEIGHT;
    if (rule.usedAt === undefined) return weight;
    const days = Math.floor((now - rule.usedAt) / DAY_MS);
    return days <= 0 ? weight : decayed(weight, days);
  }

  /** Active rules, newest first, after old unused ones have faded. */
  rules(now = Date.now()): Rule[] {
    this.sweep(now);
    return this.data.rules.toReversed();
  }

  /** Lessons that are no longer active, newest first. */
  retired(): Retired[] {
    return this.data.retired.toReversed();
  }

  find(id: string): Rule | undefined {
    return this.data.rules.find((r) => r.id === id);
  }

  /** Moves a lesson out of the active list with the reason shown next to it. */
  retire(id: string, how: Retired["how"], reason: string, now = Date.now()): boolean {
    const rule = this.data.rules.find((r) => r.id === id);
    if (!rule) return false;
    this.data.rules = this.data.rules.filter((r) => r.id !== id);
    this.data.retired.push({
      id: rule.id, text: rule.text, projectId: rule.projectId, ...(rule.provedIn ? { provedIn: rule.provedIn } : {}), from: rule.from, right: rule.right,
      ...(rule.model ? { model: rule.model } : {}), ...(rule.connection ? { connection: rule.connection } : {}), how, reason, at: now,
    });
    this.dropArtifact(rule);
    this.save();
    this.exams.remove(id);
    this.onChange();
    return true;
  }

  /** Takes a check, skill, tool or role out of every project it was proved in. */
  private dropArtifact(rule: Rule): void {
    if (!rule.form || rule.form === "lesson") return;
    const ids = new Set<string>([...(rule.provedIn ?? []).map((p) => p.projectId), rule.from.projectId, ...(rule.projectId ? [rule.projectId] : [])]);
    for (const id of ids) {
      const dir = this.projectDir(id);
      if (dir) removeForm(dir, rule);
    }
  }

  /** Unused ones, or ones that stopped helping, lose weight and fade out of the agent's messages. */
  private sweep(now: number): void {
    const old: { id: string; days: number }[] = [];
    for (const rule of this.data.rules) {
      if (rule.usedAt === undefined || this.weightOf(rule, now) >= FADE_BELOW) continue;
      old.push({ id: rule.id, days: Math.floor((now - rule.usedAt) / DAY_MS) });
    }
    for (const { id, days } of old) this.retire(id, "faded", "Not used and not helping for " + days + " days.", now);
  }

  /** It was tried again on a new model and still helped: trusted there with that model's own score, and stronger. */
  reproved(id: string, model: Model, now = Date.now(), right?: { with: Right; without: Right }): boolean {
    const rule = this.data.rules.find((r) => r.id === id);
    if (!rule) return false;
    const changed = rule.model !== model.model || (rule.connection ?? undefined) !== (model.connection ?? undefined);
    if (model.model) rule.model = model.model;
    if (model.connection) rule.connection = model.connection;
    else delete rule.connection;
    // Scores from two models are never added or relabelled: the new model starts from its own measurement.
    if (right) rule.right = right;
    else if (changed) rule.right = { with: [0, 0], without: [0, 0] };
    delete rule.staleFor;
    rule.weight = Math.min(MAX_WEIGHT, this.weightOf(rule, now) + 1);
    rule.usedAt = now;
    this.save();
    this.onChange();
    return true;
  }

  /** A job it helped, proved on a real job: it gains weight. */
  rise(id: string, now = Date.now()): boolean {
    const rule = this.data.rules.find((r) => r.id === id);
    if (!rule) return false;
    rule.weight = Math.min(MAX_WEIGHT, this.weightOf(rule, now) + 1);
    rule.usedAt = now;
    this.save();
    this.onChange();
    return true;
  }

  /** It was in a message whose job ended right: kept fresh, and brought back up to its start weight at most. */
  private warm(id: string, now: number): void {
    const rule = this.data.rules.find((r) => r.id === id);
    if (!rule) return;
    const weight = this.weightOf(rule, now);
    rule.weight = weight >= START_WEIGHT ? weight : Math.min(START_WEIGHT, weight + 1);
    rule.usedAt = now;
    this.save();
    this.onChange();
  }

  /** A use that did not help: it loses weight, and fades when it has none left. */
  fall(id: string, now = Date.now()): boolean {
    const rule = this.data.rules.find((r) => r.id === id);
    if (!rule) return false;
    const weight = Math.max(0, this.weightOf(rule, now) - 1);
    if (weight < FADE_BELOW) return this.retire(id, "faded", "It stopped helping when it was used.", now);
    rule.weight = weight;
    rule.usedAt = now;
    this.save();
    this.onChange();
    return true;
  }

  /** Strongest first, then newest. */
  private ranked(now: number): Rule[] {
    return [...this.data.rules].sort((a, b) => this.weightOf(b, now) - this.weightOf(a, now) || b.at - a.at);
  }

  /** Active, trusted lesson lines whose weight has fallen to the fading mark: try them again before they go. */
  fading(now = Date.now()): Rule[] {
    this.sweep(now);
    return this.ranked(now).filter((r) => !r.staleFor && Learned.isLine(r) && this.weightOf(r, now) <= FADING_AT);
  }

  /** The last practice that ran, if any. */
  last(): Last | null {
    return this.data.last ?? null;
  }

  /** Remembers the last practice for the one quiet line in the Memory tab. */
  noteLast(last: Last): void {
    this.data.last = last;
    this.save();
  }

  /** Only plain lessons go into the agent's message; a check, skill, tool or role lives in the project. */
  private static isLine(rule: Rule): boolean {
    return !rule.form || rule.form === "lesson";
  }

  /** Rules ready for an agent's message: active, trusted on this model, plain lines only, strongest first. */
  forMessage(projectId: string, model?: { connection?: string; model?: string; effort?: string }, now = Date.now()): Rule[] {
    this.sweep(now);
    let changed = false;
    for (const rule of this.data.rules) {
      if (!Learned.isLine(rule)) continue;
      if (rule.projectId !== projectId && rule.projectId !== null) continue;
      if (!model?.model || (rule.model === model.model && (!rule.connection || !model.connection || rule.connection === model.connection))) continue;
      if (rule.staleFor?.model === model.model && rule.staleFor.connection === model.connection) continue;
      rule.staleFor = { model: model.model, ...(model.connection ? { connection: model.connection } : {}), ...(model.effort ? { effort: model.effort } : {}) };
      changed = true;
    }
    if (changed) this.save();
    const all = this.ranked(now).filter((r) => !r.staleFor && Learned.isLine(r));
    return [
      ...all.filter((r) => r.projectId === projectId).slice(0, OF_PROJECT),
      ...all.filter((r) => r.projectId === null).slice(0, GENERAL),
    ];
  }

  /** All active lesson lines of this project and general ones, strongest first, without one. */
  textFor(projectId: string, excludeId?: string, now = Date.now()): string[] {
    const all = this.ranked(now).filter((r) => !r.staleFor && Learned.isLine(r));
    return [
      ...all.filter((r) => r.projectId === projectId && r.id !== excludeId).slice(0, OF_PROJECT),
      ...all.filter((r) => r.projectId === null && r.id !== excludeId).slice(0, GENERAL),
    ].map((r) => r.text);
  }

  /** Another kept lesson on the same thing in the same place, if there is one. */
  private sibling(rule: Pick<Rule, "text" | "projectId">): Rule | undefined {
    return this.data.rules.find((r) => r.projectId === rule.projectId && sameThing(r.text, rule.text));
  }

  /** Every project where a rule was proved, with the one that came to this store when an old rule holds none yet. */
  private provedOf(rule: Rule, other?: Rule): Proved[] {
    const list = [...(rule.provedIn ?? [])];
    if (!list.length && rule.from?.projectId) {
      const name = other?.provedIn?.find((p) => p.projectId === rule.from.projectId)?.name ?? "an earlier project";
      list.push({ projectId: rule.from.projectId, name });
    }
    return list;
  }

  private mergeProved(a: Rule, b: Rule): Proved[] {
    const out = this.provedOf(a, b);
    for (const p of this.provedOf(b, a)) if (!out.some((x) => x.projectId === p.projectId)) out.push(p);
    return out;
  }

  /** Adds one lesson. On the same thing it merges into one; proved in two projects, it holds in every project. */
  add(rule: Rule): Rule {
    const sibling = this.sibling(rule);
    if (sibling) {
      const text = mergeText(sibling.text, rule.text);
      const provedIn = this.mergeProved(sibling, rule);
      this.edit(sibling.id, { text, ...(provedIn.length ? { provedIn } : {}) });
      // The merged lesson is proved again now: it is trusted on the model that proved it, with that model's score.
      if (rule.model) {
        const changed = sibling.model !== rule.model || (sibling.connection ?? undefined) !== (rule.connection ?? undefined);
        sibling.model = rule.model;
        if (rule.connection) sibling.connection = rule.connection;
        else delete sibling.connection;
        if (changed) sibling.right = rule.right;
        delete sibling.staleFor;
        sibling.weight = Math.max(sibling.weight ?? START_WEIGHT, rule.weight ?? START_WEIGHT);
        sibling.usedAt = rule.usedAt ?? rule.at;
        this.save();
      }
      return this.data.rules.find((r) => r.id === sibling.id) ?? sibling;
    }
    // The same lesson proved on real jobs in another project: it goes everywhere by itself.
    const other = this.data.rules.find((r) => r.projectId !== rule.projectId && sameThing(r.text, rule.text));
    if (other) {
      const provedIn = this.mergeProved(other, rule);
      other.text = mergeText(other.text, rule.text);
      other.projectId = null;
      other.provedIn = provedIn;
      delete other.everywhere;
      if (rule.form && rule.form !== "lesson") {
        other.form = rule.form;
        other.formText = rule.formText;
        other.formPath = formOf(other)?.path;
      }
      if (rule.model) {
        const changed = other.model !== rule.model || (other.connection ?? undefined) !== (rule.connection ?? undefined);
        other.model = rule.model;
        if (rule.connection) other.connection = rule.connection;
        else delete other.connection;
        if (changed) other.right = rule.right;
        delete other.staleFor;
        other.weight = Math.max(other.weight ?? START_WEIGHT, rule.weight ?? START_WEIGHT);
        other.usedAt = rule.usedAt ?? rule.at;
      }
      this.save();
      this.onChange();
      return other;
    }
    this.data.rules.push(rule);
    this.save();
    this.onChange();
    return rule;
  }

  /** Changes one entry only. Every other lesson stays exactly as it was. */
  edit(id: string, patch: Partial<Pick<Rule, "text" | "projectId" | "everywhere" | "right" | "from" | "provedIn" | "form" | "formText" | "formPath">>): boolean {
    const rule = this.data.rules.find((r) => r.id === id);
    if (!rule) return false;
    Object.assign(rule, patch);
    this.save();
    this.onChange();
    return true;
  }

  forget(id: string): boolean {
    const rule = this.data.rules.find((r) => r.id === id);
    const rules = this.data.rules.filter((r) => r.id !== id);
    if (rules.length === this.data.rules.length) return false;
    this.data.rules = rules;
    if (rule) this.dropArtifact(rule);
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
    rule.provedIn = this.provedOf(rule);
    delete rule.everywhere;
    this.save();
    this.onChange();
    return true;
  }

  /** A rule the user made general outlives its project. */
  dropProject(projectId: string): void {
    for (const rule of this.data.rules.filter((r) => r.projectId === projectId)) this.forget(rule.id);
  }

  /** The rules that went out with a real message of this run, for the next result to judge. */
  recordUse(sessionId: string, ids: string[], now = Date.now()): void {
    if (!ids.length) return;
    this.data.uses[sessionId] = { ids: [...new Set(ids)], at: now };
    this.save();
  }

  usedIn(sessionId: string): string[] {
    const use = this.data.uses[sessionId];
    return use ? use.ids.filter((id) => this.data.rules.some((r) => r.id === id)) : [];
  }

  clearUse(sessionId: string): void {
    if (!this.data.uses[sessionId]) return;
    delete this.data.uses[sessionId];
    this.save();
  }

  /** The result of a real turn: a job that ended right keeps the rules it used fresh. */
  result(sessionId: string, right: boolean, now = Date.now()): void {
    if (!right) return;
    for (const id of this.usedIn(sessionId)) this.warm(id, now);
    this.clearUse(sessionId);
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
    if (this.data.pending[sessionId]) {
      delete this.data.pending[sessionId];
      this.save();
    }
    this.clearUse(sessionId);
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
