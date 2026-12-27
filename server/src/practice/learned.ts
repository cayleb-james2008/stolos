// What Stolos learned from his corrections and proved fixes: the rules, which sessions were looked at, how far an
// unfinished practice got, and what practice cost each day.
import path from "node:path";
import { Exams } from "./exams.ts";
import type { Model } from "./rehearse.ts";
import { mergeText } from "./same.ts";
import { FADE_BELOW, FADING_AT, MAX_WEIGHT, START_WEIGHT } from "./odds.ts";
import { removeForm } from "./forms.ts";
import { applyModelProof, findOtherProject, findSibling, mergeProved, promoteToGeneral, provedOf } from "./learned-merge.ts";
import {
  DAY_MS, addCost, costOfToday, evolutionSummary, isLine, loadLearnedFile, markStaleFor,
  saveLearnedFile, selectForProject, weightOf, type Data, type EvolutionSummary,
} from "./learned-store.ts";
import { artifactKindOf, isBlockedProposal, revertLearnedRule } from "./rrsi-gate.ts";
import type { Cost, Last, Pending, Retired, Right, Rule } from "./types.ts";

export type { Cost, EvolutionSummary, Last, Pending, Retired, Right, Rule };

export class Learned {
  readonly exams: Exams;
  private file: string;
  private data: Data;
  onChange: () => void = () => {};
  /** Where a project folder is, for taking away a check, skill or tool when its lesson is dropped. */
  projectDir: (projectId: string) => string | null = () => null;

  constructor(dir: string) {
    this.file = path.join(dir, "learned.json");
    this.exams = new Exams(dir);
    this.data = loadLearnedFile(this.file);
  }

  private save(): void {
    saveLearnedFile(this.file, this.data);
  }

  private touch(): void {
    this.save();
    this.onChange();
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
    const rule = this.find(id);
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
      if (rule.usedAt === undefined || weightOf(rule, now) >= FADE_BELOW) continue;
      old.push({ id: rule.id, days: Math.floor((now - rule.usedAt) / DAY_MS) });
    }
    for (const { id, days } of old) this.retire(id, "faded", "Not used and not helping for " + days + " days.", now);
  }

  /** It was tried again on a new model and still helped: trusted there with that model's own score, and stronger. */
  reproved(id: string, model: Model, now = Date.now(), right?: { with: Right; without: Right }): boolean {
    const rule = this.find(id);
    if (!rule) return false;
    const changed = rule.model !== model.model || (rule.connection ?? undefined) !== (model.connection ?? undefined);
    if (model.model) rule.model = model.model;
    if (model.connection) rule.connection = model.connection;
    else delete rule.connection;
    // Scores from two models are never added or relabelled: the new model starts from its own measurement.
    if (right) rule.right = right;
    else if (changed) rule.right = { with: [0, 0], without: [0, 0] };
    delete rule.staleFor;
    rule.weight = Math.min(MAX_WEIGHT, weightOf(rule, now) + 1);
    rule.usedAt = now;
    this.touch();
    return true;
  }

  /** A job it helped, proved on a real job: it gains weight. */
  rise(id: string, now = Date.now()): boolean {
    const rule = this.find(id);
    if (!rule) return false;
    rule.weight = Math.min(MAX_WEIGHT, weightOf(rule, now) + 1);
    rule.usedAt = now;
    this.touch();
    return true;
  }

  /** It was in a message whose job ended right: kept fresh, and brought back up to its start weight at most. */
  private warm(id: string, now: number): void {
    const rule = this.find(id);
    if (!rule) return;
    const weight = weightOf(rule, now);
    rule.weight = weight >= START_WEIGHT ? weight : Math.min(START_WEIGHT, weight + 1);
    rule.usedAt = now;
    this.touch();
  }

  /** A use that did not help: it loses weight, and fades when it has none left. */
  fall(id: string, now = Date.now()): boolean {
    const rule = this.find(id);
    if (!rule) return false;
    const weight = Math.max(0, weightOf(rule, now) - 1);
    if (weight < FADE_BELOW) return this.retire(id, "faded", "It stopped helping when it was used.", now);
    rule.weight = weight;
    rule.usedAt = now;
    this.touch();
    return true;
  }

  private ranked(now: number): Rule[] {
    return [...this.data.rules].sort((a, b) => weightOf(b, now) - weightOf(a, now) || b.at - a.at);
  }

  /** Active, trusted lesson lines whose weight has fallen to the fading mark: try them again before they go. */
  fading(now = Date.now()): Rule[] {
    this.sweep(now);
    return this.ranked(now).filter((r) => !r.staleFor && isLine(r) && weightOf(r, now) <= FADING_AT);
  }

  last(): Last | null {
    return this.data.last ?? null;
  }

  noteLast(last: Last): void {
    this.data.last = last;
    this.save();
  }

  /** Rules ready for an agent's message: active, trusted on this model, plain lines only, strongest first. */
  forMessage(projectId: string, model?: { connection?: string; model?: string; effort?: string }, now = Date.now()): Rule[] {
    this.sweep(now);
    if (markStaleFor(this.data.rules, projectId, model)) this.save();
    return selectForProject(this.ranked(now), projectId);
  }

  /** All active lesson lines of this project and general ones, strongest first, without one. */
  textFor(projectId: string, excludeId?: string, now = Date.now()): string[] {
    return selectForProject(this.ranked(now), projectId, excludeId).map((r) => r.text);
  }

  /** Adds one lesson unless previously reverted/rejected (anti-repeat). Merges siblings & promotes cross-project rules. */
  add(rule: Rule): Rule | null {
    if (isBlockedProposal(path.dirname(this.file), artifactKindOf(rule.form), rule.text, rule.formText)) return null;
    const sibling = findSibling(this.data.rules, rule);
    if (sibling) {
      const provedIn = mergeProved(sibling, rule);
      this.edit(sibling.id, { text: mergeText(sibling.text, rule.text), ...(provedIn.length ? { provedIn } : {}) });
      if (rule.model) {
        applyModelProof(sibling, rule);
        this.save();
      }
      return this.find(sibling.id) ?? sibling;
    }
    const other = findOtherProject(this.data.rules, rule);
    if (other) {
      promoteToGeneral(other, rule);
      this.touch();
      return other;
    }
    this.data.rules.push(rule);
    this.touch();
    return rule;
  }

  edit(id: string, patch: Partial<Pick<Rule, "text" | "projectId" | "everywhere" | "right" | "from" | "provedIn" | "form" | "formText" | "formPath">>): boolean {
    const rule = this.find(id);
    if (!rule) return false;
    Object.assign(rule, patch);
    this.touch();
    return true;
  }

  forget(id: string): boolean {
    const rule = this.find(id);
    const rules = this.data.rules.filter((r) => r.id !== id);
    if (rules.length === this.data.rules.length) return false;
    this.data.rules = rules;
    if (rule) this.dropArtifact(rule);
    this.save();
    this.exams.remove(id);
    this.onChange();
    return true;
  }

  everywhere(id: string): boolean {
    const rule = this.find(id);
    if (!rule) return false;
    rule.projectId = null;
    rule.provedIn = provedOf(rule);
    delete rule.everywhere;
    this.touch();
    return true;
  }

  dropProject(projectId: string): void {
    for (const rule of this.data.rules.filter((r) => r.projectId === projectId)) this.forget(rule.id);
  }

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

  result(sessionId: string, right: boolean, now = Date.now()): void {
    if (!right) return;
    for (const id of this.usedIn(sessionId)) this.warm(id, now);
    this.clearUse(sessionId);
  }

  judged(sessionId: string): number | undefined {
    return this.data.judged[sessionId];
  }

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

  /** 1-click revert: retires rule, drops project artifacts, and blocks re-proposal via diff_sha256. */
  revert(id: string, reason = "Reverted by user."): boolean { return revertLearnedRule(this, path.dirname(this.file), id, reason); }
  evolution(): EvolutionSummary | null { return evolutionSummary(this.data, path.dirname(this.file)); }
  today(): Cost { return costOfToday(this.data); }
  spend(): void { addCost(this.data, { sessions: 1 }); this.save(); }
  addTokens(tokens: number): void { if (tokens > 0) { addCost(this.data, { tokens }); this.save(); } }
}
