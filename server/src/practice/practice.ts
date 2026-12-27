// Event-triggered online RSI & practice: zero background polling timers on boot (owner no-timers rule).
// Captures friction passively on turn end and runs evolution on explicit "Never repeat this", manual trigger,
// or >= 2-run recurring friction clusters, compatible with any ready model connection.
import type { Runs } from "../run/runs.ts";
import type { TurnContext } from "../run/hooks.ts";
import { boxStatus } from "../box.ts";
import { KEY_IDS, isFreeModel } from "../model-catalog.ts";
import { serviceOf } from "../run/launch.ts";
import type { ConnectionInfo } from "../connections.ts";
import type { SessionRec } from "../types.ts";
import { findAll, type Candidate } from "./find.ts";
import { learnFrom, retestRule } from "./lesson.ts";
import type { Cost, EvolutionSummary, Last, Pending, Retired, Rule } from "./learned.ts";
import { TOKENS_A_DAY } from "./odds.ts";
import { Refused, type Model } from "./rehearse.ts";
import { TooBig } from "./stage.ts";
import { AceBulletStore, SessionAceNotes } from "./ace-notes.ts";
import { captureTurnTrace, isNeverRepeatRequest, readTraces, recurringClusters } from "./trace-capture.ts";

const MINUTE = 60_000;
const SESSIONS_A_DAY = 3;
const USAGE_MAX = 60;
const USAGE_EVERY = 10 * MINUTE;
const FREE = /(-|:)free$/;
const KEYED = new Set<string>(KEY_IDS);

export type State = {
  rules: Rule[];
  retired: Retired[];
  practising: { title: string } | null;
  today: Cost;
  last: Last | null;
  evolution?: EvolutionSummary;
};
export type TriggerResult = { started: boolean; reason: string; practising: State["practising"] };

const tomorrow = (): number => { const d = new Date(); d.setHours(24, 0, 0, 0); return d.getTime(); };
const idleSetting = (): number => { const n = Number(process.env.FLEET_IDE_PRACTICE_MS || 0); return Number.isFinite(n) && n > 0 ? n : 0; };
export const limitFor = (seconds: number): number => Math.min(Math.max(seconds * 4000, 10 * MINUTE), 60 * MINUTE);

/** Only a connection that goes through Stolos's own model proxy: the practice box has no internet. */
export function modelFor(rec: SessionRec): Model | null {
  const connection = serviceOf(rec);
  if (!rec.model || !connection || !KEYED.has(connection)) return null;
  if (connection === "opencode-go" || isFreeModel(connection, { id: rec.model, free: false })) return { connection, model: rec.model, effort: rec.effort };
  return null;
}

const underUsageCap = (info: { usage?: ConnectionInfo["usage"]; quota?: ConnectionInfo["quota"] }): boolean => {
  const meters = info.quota?.length ? info.quota : info.usage ?? [];
  return !meters.some((w) => w.percent > USAGE_MAX);
};

/** Pick any ready model across connected services (free preferred first; never deadlocked on unkeyed OR/NIM). */
export function readyModelOf(list: Array<Omit<ConnectionInfo, "id"> & { id: string }>): Model | null {
  for (const info of list) {
    if (info.state !== "ready" || !underUsageCap(info)) continue;
    const free = (info.models ?? []).find((m) => isFreeModel(info.id, m) || FREE.test(m.id));
    if (free) return { connection: info.id, model: free.id };
  }
  for (const info of list) {
    if (info.state !== "ready" || !underUsageCap(info)) continue;
    const first = (info.models ?? [])[0];
    if (first) return { connection: info.id, model: first.id };
  }
  return null;
}

type Found = { session: SessionRec; candidates: Candidate[]; model: Model };

export class Practice {
  readonly aceNotes = new SessionAceNotes();
  readonly aceBullets: AceBulletStore;
  private runs: Runs;
  private idleMs: number;
  private timer: NodeJS.Timeout | null = null;
  private current: { abort: AbortController; done: Promise<void> } | null = null;
  private practising: State["practising"] = null;
  private asked = Date.now();
  private waitUntil = 0;
  private closed = false;
  private empty = new Set<string>();
  private listed: { at: number; list: Promise<ConnectionInfo[]> } | null = null;

  constructor(runs: Runs, opts: { idleMs?: number } = {}) {
    this.runs = runs;
    this.aceBullets = new AceBulletStore(runs.store.dir);
    this.idleMs = opts.idleMs ?? idleSetting();
    runs.onAsked = () => this.interrupt();
    runs.beforeDispose = () => this.close();
    runs.learned.onChange = () => this.tell();
    const prevAfter = runs.hooks.afterTurn;
    runs.registerHooks({ afterTurn: async (ctx, outcome) => { await prevAfter(ctx, outcome); this.onTurnEnded(ctx); } });
    if (this.idleMs > 0) {
      this.timer = setInterval(() => void this.tick(false), Math.min(Math.max(this.idleMs / 4, 50), 10_000));
      this.timer.unref();
    }
  }

  hasBackgroundTimer(): boolean { return Boolean(this.timer); }

  state(): State {
    const evolution = this.runs.learned.evolution();
    return {
      rules: this.runs.learned.rules(),
      retired: this.runs.learned.retired(),
      practising: this.practising,
      today: this.runs.learned.today(),
      last: this.runs.learned.last(),
      ...(evolution ? { evolution } : {}),
    };
  }

  private canSpend(): boolean { const t = this.runs.learned.today(); return t.sessions < SESSIONS_A_DAY && t.tokens < TOKENS_A_DAY; }
  forget(id: string): boolean { return this.runs.learned.forget(id); }
  everywhere(id: string): boolean { return this.runs.learned.everywhere(id); }
  revert(id: string, reason?: string): boolean { return this.runs.learned.revert(id, reason); }
  switch(on: boolean): void { this.runs.store.setPractice(on); if (!on) this.current?.abort.abort(); }
  private tell(): void { this.runs.events.broadcast("learned.updated", this.state()); }
  interrupt(): void { this.asked = Date.now(); this.current?.abort.abort(); }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.current?.abort.abort();
    await this.current?.done;
  }

  /** Event-triggered passive trace capture + ACE working notes on turn end; triggers one pass on never-repeat or >= 2-run cluster. */
  onTurnEnded(ctx: TurnContext): void {
    if (this.closed || ctx.rec.hidden || ctx.rec.practice) return;
    const events = this.runs.events.eventsFor(ctx.sessionId);
    const captured = captureTurnTrace(this.runs.store.dir, { sessionId: ctx.sessionId, projectId: ctx.rec.projectId, turnId: ctx.turnId, events });
    const modelKey = ctx.rec.connection && ctx.rec.model ? `${ctx.rec.connection}/${ctx.rec.model}` : ctx.rec.model || "default";
    for (const trace of captured) {
      this.aceNotes.add(ctx.sessionId, trace.summary, trace.kind === "never_repeat" ? "decision" : "trap");
    }
    if (!this.runs.store.practiceOn()) return;
    const explicit = isNeverRepeatRequest(ctx.prompt) || captured.some((t) => t.kind === "never_repeat");
    const clusters = captured.length ? recurringClusters(readTraces(this.runs.store.dir, { projectId: ctx.rec.projectId }), 2) : [];
    if (explicit || clusters.length > 0) {
      for (const note of this.aceNotes.list(ctx.sessionId)) {
        this.aceBullets.promoteWorkingNote(this.aceNotes, ctx.sessionId, note.id, { projectId: ctx.rec.projectId, modelKey });
      }
      this.aceBullets.prune();
      queueMicrotask(() => void this.trigger({ sessionId: ctx.sessionId, reason: explicit ? "never_repeat" : "cluster" }));
    }
  }

  /** Event-triggered / manual evolution run (no idle wait required). */
  async trigger(opts: { sessionId?: string; reason?: string; force?: boolean } = {}): Promise<TriggerResult> {
    if (this.closed) return { started: false, reason: "closed", practising: null };
    if (this.current) return { started: false, reason: "already_running", practising: this.practising };
    if (!opts.force && !this.runs.store.practiceOn()) return { started: false, reason: "practice_off", practising: null };
    if (this.runs.working) return { started: false, reason: "working", practising: null };
    if (!boxStatus().ready) return { started: false, reason: "box_unavailable", practising: null };
    if (opts.force) this.waitUntil = 0;
    void this.tick(true, opts.sessionId);
    return { started: true, reason: opts.reason ?? "manual", practising: this.practising };
  }

  private quiet(manual: boolean): boolean {
    const now = Date.now();
    return !this.closed && !this.current && (manual || this.runs.store.practiceOn()) && !this.runs.working && (manual || now - this.asked >= this.idleMs) && now >= this.waitUntil;
  }

  private async tick(manual: boolean, preferSessionId?: string): Promise<void> {
    if (!this.quiet(manual) || !boxStatus().ready) return;
    const abort = new AbortController();
    const done = this.next(abort.signal, preferSessionId).catch((err) => {
      if (err instanceof Refused) { this.waitUntil = tomorrow(); return; }
      this.waitUntil = Date.now() + Math.max(this.idleMs, 5_000);
      console.error("[fleet-ide] practice: " + String((err as Error).message || err));
    });
    this.current = { abort, done };
    await done;
    this.current = null;
  }

  private async connectionList(): Promise<ConnectionInfo[]> {
    const { connections } = this.runs;
    if (!connections) return [];
    if (!this.listed || Date.now() - this.listed.at >= USAGE_EVERY) this.listed = { at: Date.now(), list: connections.list() };
    return this.listed.list;
  }

  private async free(model: Model): Promise<boolean> {
    const { connections } = this.runs;
    if (!connections || FREE.test(model.model!)) return true;
    const info = (await this.connectionList()).find((c) => c.id === model.connection);
    return info?.state === "ready" && underUsageCap(info);
  }

  private async modelForSession(session: SessionRec, list: () => Promise<ConnectionInfo[]>): Promise<Model | null> {
    const own = modelFor(session);
    if (own && FREE.test(own.model!)) return own;
    return this.runs.connections ? readyModelOf(await list()) : own;
  }

  private async modelForRule(rule: Rule): Promise<Model | null> {
    const session = this.runs.store.getSession(rule.from.sessionId);
    const own = session ? modelFor(session) : null;
    if (own && (FREE.test(own.model!) || !this.runs.connections)) return own;
    return this.runs.connections ? readyModelOf(await this.connectionList()) : null;
  }

  private async modelForStale(rule: Rule): Promise<Model | null> {
    const m = rule.staleFor;
    if (!m?.connection || !KEYED.has(m.connection)) return null;
    if (FREE.test(m.model) || !this.runs.connections) return m.connection === "opencode-go" || isFreeModel(m.connection, { id: m.model, free: false }) ? m : null;
    const found = (await this.connectionList()).find((c) => c.id === m.connection)?.models.find((x) => x.id === m.model);
    return found && isFreeModel(m.connection, found) ? m : null;
  }

  private async pick(preferSessionId?: string): Promise<Found | null> {
    const { store, learned, events } = this.runs;
    const rank = (s: SessionRec) => Number(s.id === preferSessionId) * 2 + Number(Boolean(learned.unfinished(s.id, s.turns)));
    let connections: Promise<ConnectionInfo[]> | null = null;
    const list = () => (connections ??= this.connectionList());
    for (const session of store.listSessions().sort((a, b) => rank(b) - rank(a))) {
      if (session.status === "running" || session.status === "attention" || learned.judged(session.id) === session.turns) continue;
      if (!this.canSpend() && !learned.unfinished(session.id, session.turns)?.spent) continue;
      const key = session.id + "@" + session.turns;
      if (this.empty.has(key)) continue;
      const candidates = session.turns > 0 ? findAll(events.eventsFor(session.id)) : [];
      if (!candidates.length) { this.empty.add(key); continue; }
      const model = await this.modelForSession(session, list);
      if (model && (await this.free(model))) return { session: { ...session }, candidates, model };
    }
    return null;
  }

  private async retest(signal: AbortSignal, kind: "model" | "fading"): Promise<boolean> {
    const { learned } = this.runs;
    if (!this.canSpend()) return false;
    const exams = learned.exams.all().filter((e) => !e.kind);
    const rule = kind === "model" ? learned.rules().find((r) => r.staleFor) : learned.fading().find((r) => exams.some((e) => e.ruleId === r.id));
    if (!rule) return false;
    const exam = exams.find((e) => e.ruleId === rule.id);
    if (!exam) { learned.retire(rule.id, "dropped", "The model changed and there was no saved job to try it again on."); return true; }
    const model = kind === "model" ? await this.modelForStale(rule) : await this.modelForRule(rule);
    if (!model || !(await this.free(model))) return false;
    this.practising = { title: "Checking an old lesson on " + model.model };
    this.tell();
    try {
      learned.spend();
      await retestRule(this.runs, rule, exam, model, signal, limitFor(60));
    } catch (err) {
      if (signal.aborted) return true;
      throw err;
    } finally { this.practising = null; this.tell(); }
    const kept = Boolean(learned.find(rule.id));
    if (kept || learned.retired().some((r) => r.id === rule.id)) {
      const line = kind === "fading"
        ? "Practised “" + rule.text + "”: " + (kept ? "kept the lesson." : "dropped the lesson.")
        : "Practised an old lesson on " + (model.model ?? "a new model") + ": " + (kept ? "kept the lesson." : "dropped the lesson.");
      learned.noteLast({ at: Date.now(), line });
      this.tell();
    }
    return true;
  }

  private async next(signal: AbortSignal, preferSessionId?: string): Promise<void> {
    if (await this.retest(signal, "model") || await this.retest(signal, "fading")) return;
    const found = await this.pick(preferSessionId);
    if (!found || signal.aborted || this.runs.working) return;
    const { session, candidates } = found;
    const { learned } = this.runs;
    const pending: Pending = learned.unfinished(session.id, session.turns) ?? { turns: session.turns, errors: 0, spent: false, proof: {}, with: [0, 0], without: [0, 0], similar: { with: [0, 0], without: [0, 0] }, exams: {} };
    const chosen = pending.turn === undefined ? candidates[0]! : candidates.find((c) => c.turn === pending.turn && (!pending.kind || c.kind === pending.kind)) ?? candidates.find((c) => c.turn === pending.turn) ?? candidates[0]!;
    this.practising = { title: session.title };
    this.tell();
    try {
      const kept = await learnFrom({ runs: this.runs, session, candidates, model: found.model, pending, signal, limitMs: limitFor(chosen.seconds) });
      learned.finish(session.id, session.turns);
      if (kept !== undefined) learned.noteLast({ at: Date.now(), line: "Practised “" + session.title + "”: " + (kept ? "kept a lesson." : "no lesson kept.") });
    } catch (err) {
      if (signal.aborted) return;
      if (err instanceof Refused) { this.waitUntil = tomorrow(); return; }
      pending.errors++;
      if (pending.errors > 1 || err instanceof TooBig) learned.finish(session.id, session.turns);
      else learned.keep(session.id, pending);
      throw err;
    } finally { this.practising = null; this.tell(); }
  }
}
