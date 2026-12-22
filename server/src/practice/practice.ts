// When nothing is running, practise a request he had to correct. The moment he sends anything, stop.
import type { Runs } from "../run/runs.ts";
import { boxStatus } from "../box.ts";
import { serviceOf } from "../run/launch.ts";
import type { ConnectionInfo } from "../connections.ts";
import type { SessionRec } from "../types.ts";
import { find, type Candidate } from "./find.ts";
import { learnFrom } from "./lesson.ts";
import type { Cost, Pending, Rule } from "./learned.ts";
import type { Model } from "./rehearse.ts";
import { TooBig } from "./stage.ts";

const IDLE_MS = 3 * 60_000;
const MINUTE = 60_000;
const SESSIONS_A_DAY = 3;
/** A connection is left alone when a usage window of it is fuller than this, and asked about it this seldom. */
const USAGE_MAX = 60;
const USAGE_EVERY = 10 * MINUTE;
/** A free model takes nothing from a plan. */
const FREE = /(-|:)free$/;

export type State = { rules: Rule[]; practising: { title: string } | null; today: Cost };

const idleSetting = (): number => {
  const n = Number(process.env.FLEET_IDE_PRACTICE_MS || IDLE_MS);
  return Number.isFinite(n) && n >= 0 ? n : IDLE_MS;
};

/** Each practice run may take twice as long as the first real one did, between 10 and 40 minutes. */
export const limitFor = (seconds: number): number => Math.min(Math.max(seconds * 2000, 10 * MINUTE), 40 * MINUTE);

/** Only a connection that goes through Stolos's own model proxy: the practice box has no internet. */
export function modelFor(rec: SessionRec): Model | null {
  const connection = serviceOf(rec);
  if (!rec.model) return null;
  if (connection === "opencode-go" || (connection === "openrouter" && rec.model.endsWith(":free"))) return { connection, model: rec.model, effort: rec.effort };
  return null;
}

type Found = { session: SessionRec; candidate: Candidate; model: Model };

export class Practice {
  private runs: Runs;
  private idleMs: number;
  private timer: NodeJS.Timeout | null = null;
  private current: { abort: AbortController; done: Promise<void> } | null = null;
  private practising: State["practising"] = null;
  private asked = Date.now();
  private waitUntil = 0;
  private closed = false;
  /** Sessions already read that hold no correction. */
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
    return { rules: this.runs.learned.rules(), practising: this.practising, today: this.runs.learned.today() };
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
      this.waitUntil = Date.now() + this.idleMs;
      console.error("[fleet-ide] practice: " + String((err as Error).message || err));
    });
    this.current = { abort, done };
    await done;
    this.current = null;
  }

  private async free(model: Model): Promise<boolean> {
    const { connections } = this.runs;
    if (!connections || FREE.test(model.model!)) return true;
    if (!this.listed || Date.now() - this.listed.at >= USAGE_EVERY) this.listed = { at: Date.now(), list: connections.list() };
    const info = (await this.listed.list).find((c) => c.id === model.connection);
    return info?.state === "ready" && !info.usage?.some((window) => window.percent > USAGE_MAX);
  }

  /** What to go on with: an unfinished practice first, else the newest session with something to learn. */
  private async pick(): Promise<Found | null> {
    const { store, learned, events } = this.runs;
    const begun = (s: SessionRec) => Number(Boolean(learned.unfinished(s.id, s.turns)));
    for (const session of store.listSessions().sort((a, b) => begun(b) - begun(a))) {
      if (session.status === "running" || session.status === "attention" || learned.judged(session.id) === session.turns) continue;
      // The day's limit holds for new sessions; one already counted may be finished.
      if (learned.today().sessions >= SESSIONS_A_DAY && !learned.unfinished(session.id, session.turns)?.spent) continue;
      const key = session.id + "@" + session.turns;
      const model = modelFor(session);
      if (!model || this.empty.has(key)) continue;
      const candidate = session.turns > 1 ? find(events.eventsFor(session.id)) : null;
      if (!candidate) this.empty.add(key);
      else if (await this.free(model)) return { session: { ...session }, candidate, model };
    }
    return null;
  }

  private async next(signal: AbortSignal): Promise<void> {
    const found = await this.pick();
    // He may have asked for something while the list was read.
    if (!found || signal.aborted || this.runs.working) return;
    const { session, candidate } = found;
    const { learned } = this.runs;
    const pending: Pending = learned.unfinished(session.id, session.turns) ?? { turns: session.turns, errors: 0, spent: false, proof: {}, with: [0, 0], exams: {} };
    this.practising = { title: session.title };
    this.tell();
    try {
      await learnFrom({ runs: this.runs, ...found, pending, signal, limitMs: limitFor(candidate.seconds) });
      learned.finish(session.id, session.turns);
    } catch (err) {
      // Broken off by him or by a shutdown: what was measured is saved and no try is used up.
      if (signal.aborted) return;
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
