// When nothing is running, practise work he had to correct, or a check that failed and then passed. The moment he
// sends anything, stop.
import type { Runs } from "../run/runs.ts";
import { boxStatus } from "../box.ts";
import { serviceOf } from "../run/launch.ts";
import type { ConnectionInfo } from "../connections.ts";
import type { SessionRec } from "../types.ts";
import { findAll, type Candidate } from "./find.ts";
import { learnFrom, retestRule } from "./lesson.ts";
import type { Cost, Last, Pending, Retired, Rule } from "./learned.ts";
import { TOKENS_A_DAY } from "./odds.ts";
import { Refused, type Model } from "./rehearse.ts";
import { TooBig } from "./stage.ts";

const IDLE_MS = 3 * 60_000;
const MINUTE = 60_000;
/** What practice may start in one day before it waits for tomorrow, on top of the service's own free limit. */
const SESSIONS_A_DAY = 3;
/** A connection is left alone when a usage window of it is fuller than this, and asked about it this seldom. */
const USAGE_MAX = 60;
const USAGE_EVERY = 10 * MINUTE;
/** A free model takes nothing from a plan. */
const FREE = /(-|:)free$/;

export type State = { rules: Rule[]; retired: Retired[]; practising: { title: string } | null; today: Cost; last: Last | null };

/** The start of tomorrow, so a refused free call is not tried again today. */
const tomorrow = (): number => {
  const date = new Date();
  date.setHours(24, 0, 0, 0);
  return date.getTime();
};

const idleSetting = (): number => {
  const n = Number(process.env.FLEET_IDE_PRACTICE_MS || IDLE_MS);
  return Number.isFinite(n) && n >= 0 ? n : IDLE_MS;
};

/** Each practice run may take four times as long as the first real one did, between 10 and 60 minutes. */
export const limitFor = (seconds: number): number => Math.min(Math.max(seconds * 4000, 10 * MINUTE), 60 * MINUTE);

/** Only a connection that goes through Stolos's own model proxy: the practice box has no internet. */
export function modelFor(rec: SessionRec): Model | null {
  const connection = serviceOf(rec);
  if (!rec.model) return null;
  if (connection === "opencode-go" || (connection === "openrouter" && rec.model.endsWith(":free"))) return { connection, model: rec.model, effort: rec.effort };
  return null;
}

/** A free model of a connected keyed service, for a run that used Claude, ChatGPT or a paid model. */
function freeOf(list: ConnectionInfo[]): Model | null {
  for (const info of list) {
    if (info.state !== "ready") continue;
    if (info.id !== "opencode-go" && info.id !== "openrouter") continue;
    const model = (info.models ?? []).find((m) => m.free || FREE.test(m.id) || (info.id === "openrouter" && m.id.endsWith(":free")));
    if (model) return { connection: info.id, model: model.id };
  }
  return null;
}

type Found = { session: SessionRec; candidates: Candidate[]; model: Model };

export class Practice {
  private runs: Runs;
  private idleMs: number;
  private timer: NodeJS.Timeout | null = null;
  private current: { abort: AbortController; done: Promise<void> } | null = null;
  private practising: State["practising"] = null;
  private asked = Date.now();
  private waitUntil = 0;
  private closed = false;
  /** Sessions already read that hold nothing to learn from. */
  private empty = new Set<string>();
  private listed: { at: number; list: Promise<ConnectionInfo[]> } | null = null;

  constructor(runs: Runs, opts: { idleMs?: number } = {}) {
    this.runs = runs;
    this.idleMs = opts.idleMs ?? idleSetting();
    runs.onAsked = () => this.interrupt();
    runs.beforeDispose = () => this.close();
    runs.learned.onChange = () => this.tell();
    if (this.idleMs > 0) {
      this.timer = setInterval(() => void this.tick(), Math.min(Math.max(this.idleMs / 4, 50), 10_000));
      this.timer.unref();
    }
  }

  state(): State {
    return { rules: this.runs.learned.rules(), retired: this.runs.learned.retired(), practising: this.practising, today: this.runs.learned.today(), last: this.runs.learned.last() };
  }

  /** Whether the day still has room for another practice, in sessions and tokens. */
  private canSpend(): boolean {
    const today = this.runs.learned.today();
    return today.sessions < SESSIONS_A_DAY && today.tokens < TOKENS_A_DAY;
  }

  forget(id: string): boolean {
    return this.runs.learned.forget(id);
  }

  everywhere(id: string): boolean {
    return this.runs.learned.everywhere(id);
  }

  /** His off switch. Kept rules still apply. */
  switch(on: boolean): void {
    this.runs.store.setPractice(on);
    if (!on) this.current?.abort.abort();
  }

  private tell(): void {
    this.runs.events.broadcast("learned.updated", this.state());
  }

  /** He sent something: the practice makes way. */
  interrupt(): void {
    this.asked = Date.now();
    this.current?.abort.abort();
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.current?.abort.abort();
    await this.current?.done;
  }

  private quiet(): boolean {
    const now = Date.now();
    return !this.closed && !this.current && this.runs.store.practiceOn() && !this.runs.working && now - this.asked >= this.idleMs && now >= this.waitUntil;
  }

  private async tick(): Promise<void> {
    if (!this.quiet() || !boxStatus().ready) return;
    const abort = new AbortController();
    const done = this.next(abort.signal).catch((err) => {
      // A free service that refused or is used up is not an error for him: practice waits quietly until tomorrow.
      if (err instanceof Refused) {
        this.waitUntil = tomorrow();
        return;
      }
      this.waitUntil = Date.now() + this.idleMs;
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
    return info?.state === "ready" && !info.usage?.some((window) => window.percent > USAGE_MAX);
  }

  /** A model to practise this session with: its own when that is free, else a free model of a connected service. */
  private async modelForSession(session: SessionRec, list: () => Promise<ConnectionInfo[]>): Promise<Model | null> {
    const own = modelFor(session);
    if (own && FREE.test(own.model!)) return own;
    if (!this.runs.connections) return own;
    // A run on Claude, ChatGPT or a paid model learns on a connected free model, never on that model.
    return freeOf(await list());
  }

  /** A free model for an old lesson: its own saved session's when that is free, else a connected free model. */
  private async modelForRule(rule: Rule): Promise<Model | null> {
    const session = this.runs.store.getSession(rule.from.sessionId);
    const own = session ? modelFor(session) : null;
    if (own && (FREE.test(own.model!) || !this.runs.connections)) return own;
    if (!this.runs.connections) return null;
    return freeOf(await this.connectionList());
  }

  /** The model to try a stale lesson on: the one he changed to, only when it is on a free connection and free. */
  private async modelForStale(rule: Rule): Promise<Model | null> {
    const m = rule.staleFor;
    if (!m) return null;
    const usable = m.connection === "opencode-go" || (m.connection === "openrouter" && /:free$/.test(m.model));
    if (!usable) return null;
    if (FREE.test(m.model) || !this.runs.connections) return m;
    const info = (await this.connectionList()).find((c) => c.id === m.connection);
    return info?.models.find((x) => x.id === m.model)?.free ? m : null;
  }

  /** What to go on with: an unfinished practice first, else the newest session with something to learn. */
  private async pick(): Promise<Found | null> {
    const { store, learned, events } = this.runs;
    const begun = (s: SessionRec) => Number(Boolean(learned.unfinished(s.id, s.turns)));
    let connections: Promise<ConnectionInfo[]> | null = null;
    const list = () => (connections ??= this.connectionList());
    for (const session of store.listSessions().sort((a, b) => begun(b) - begun(a))) {
      if (session.status === "running" || session.status === "attention" || learned.judged(session.id) === session.turns) continue;
      // The day's limit holds for new sessions; one already counted may be finished.
      if (!this.canSpend() && !learned.unfinished(session.id, session.turns)?.spent) continue;
      const key = session.id + "@" + session.turns;
      if (this.empty.has(key)) continue;
      const candidates = session.turns > 0 ? findAll(events.eventsFor(session.id)) : [];
      if (!candidates.length) {
        this.empty.add(key);
        continue;
      }
      const model = await this.modelForSession(session, list);
      if (!model) continue;
      if (await this.free(model)) return { session: { ...session }, candidates, model };
    }
    return null;
  }

  /**
   * An old rule that is waiting: untrusted after a model change, or fading. Try it again on its saved real job on a
   * free connection, and keep or drop it on the result. `kind` "model" first, then "fading".
   */
  private async retest(signal: AbortSignal, kind: "model" | "fading"): Promise<boolean> {
    const { learned } = this.runs;
    if (!this.canSpend()) return false;
    const exams = learned.exams.all().filter((e) => !e.kind);
    const rule = kind === "model" ? learned.rules().find((r) => r.staleFor) : learned.fading().find((r) => exams.some((e) => e.ruleId === r.id));
    if (!rule) return false;
    const exam = exams.find((e) => e.ruleId === rule.id);
    if (!exam) {
      learned.retire(rule.id, "dropped", "The model changed and there was no saved job to try it again on.");
      return true;
    }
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
    } finally {
      this.practising = null;
      this.tell();
    }
    // He may have forgotten the lesson while it was tried: then there is nothing to report.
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

  private async next(signal: AbortSignal): Promise<void> {
    if (await this.retest(signal, "model")) return;
    if (await this.retest(signal, "fading")) return;
    const found = await this.pick();
    // He may have asked for something while the list was read.
    if (!found || signal.aborted || this.runs.working) return;
    const { session, candidates } = found;
    const { learned } = this.runs;
    const pending: Pending = learned.unfinished(session.id, session.turns) ?? { turns: session.turns, errors: 0, spent: false, proof: {}, with: [0, 0], without: [0, 0], similar: { with: [0, 0], without: [0, 0] }, exams: {} };
    const chosen = pending.turn === undefined
      ? candidates[0]!
      : candidates.find((c) => c.turn === pending.turn && (!pending.kind || c.kind === pending.kind)) ?? candidates.find((c) => c.turn === pending.turn) ?? candidates[0]!;
    this.practising = { title: session.title };
    this.tell();
    try {
      const kept = await learnFrom({ runs: this.runs, session, candidates, model: found.model, pending, signal, limitMs: limitFor(chosen.seconds) });
      learned.finish(session.id, session.turns);
      if (kept !== undefined) learned.noteLast({ at: Date.now(), line: "Practised “" + session.title + "”: " + (kept ? "kept a lesson." : "no lesson kept.") });
    } catch (err) {
      // Broken off by him or by a shutdown: what was measured is saved and no try is used up.
      if (signal.aborted) return;
      // A free service that refused or is used up: keep what was measured and try again tomorrow, with no error.
      if (err instanceof Refused) {
        this.waitUntil = tomorrow();
        return;
      }
      pending.errors++;
      // Once more later; after that the session counts as judged.
      if (pending.errors > 1 || err instanceof TooBig) learned.finish(session.id, session.turns);
      else learned.keep(session.id, pending);
      throw err;
    } finally {
      this.practising = null;
      this.tell();
    }
  }
}
