import type { Store } from "../store.ts";
import type { FleetEvent } from "../types.ts";
import { whyFailed } from "../util.ts";
import { openTurn } from "./history.ts";

const UNSAVED = "The rest of this request could not be saved, so it is missing here. What the agent changed is in your files.";
export const EVENT_PAGE_DEFAULT = 300;
export const EVENT_PAGE_MAX = 1000;

export type EventsPage = {
  events: FleetEvent[];
  metaEvents: FleetEvent[];
  hasEarlier: boolean;
  oldestSeq: number | null;
  limit: number;
  totalEvents: number;
};

// "gate" is what old logs hold where new ones hold "result".
const META_TYPES = new Set(["commands", "usage", "config", "gate", "result", "plan"]);

/** What from before the page replay needs: every commands list, the latest of the other metadata and, when the page
 *  begins in the middle of a turn, its start, the words that started it and the questions still open. */
function metaBefore(all: FleetEvent[], start: number): FleetEvent[] {
  if (start <= 0) return [];
  const commands: FleetEvent[] = [];
  const latest = new Map<string, FleetEvent>();
  let words: FleetEvent[] = [];
  let turn: FleetEvent[] = [];
  for (const ev of all.slice(0, start)) {
    if (ev.type === "commands") commands.push(ev);
    else if (META_TYPES.has(ev.type)) latest.set(ev.type, ev);
    else if (ev.type === "user.message") words = [ev];
    else if (ev.type === "turn.started") turn = [...words, ev];
    else if (ev.type === "turn.ended") turn = [];
    else if (ev.type === "ask") turn.push(ev);
    else if (ev.type === "ask.done") turn = turn.filter((e) => e.type !== "ask" || e.data.id !== ev.data.id);
  }
  return [...commands, ...latest.values(), ...turn].sort((a, b) => a.seq - b.seq);
}

/** The one place events are numbered, logged and sent to the screen. */
export class Events {
  readonly store: Store;
  private subs = new Set<(ev: FleetEvent) => void>();
  private seq: number;
  private closed = false;

  constructor(store: Store) {
    this.store = store;
    this.seq = store.maxEventSeq();
  }

  subscribe(fn: (ev: FleetEvent) => void): () => boolean {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  close(): void {
    this.closed = true;
  }

  private next(sessionId: string | undefined, type: string, data: Record<string, unknown>): FleetEvent {
    // A copy, so later changes to stored records cannot rewrite an event already sent or logged.
    return { seq: ++this.seq, at: Date.now(), sessionId, type, data: structuredClone(data) };
  }

  private send(ev: FleetEvent): void {
    for (const fn of this.subs) {
      try {
        fn(ev);
      } catch {
        // a broken subscriber must not break a run
      }
    }
  }

  emit(sessionId: string | undefined, type: string, data: Record<string, unknown>): FleetEvent {
    const ev = this.next(sessionId, type, data);
    // A late callback must not recreate the log of a removed run.
    const session = sessionId ? this.store.getSession(sessionId) : undefined;
    if (this.closed || (sessionId && !session)) return ev;
    const saved = sessionId ? this.store.appendEvent(ev) : null;
    // A practice run is kept in its log, but the screen never hears of it.
    if (session?.hidden) return ev;
    this.send(ev);
    if (saved?.transition === "failed") {
      this.broadcast("notice", { text: "This run is not being saved: " + whyFailed(saved.error) + ". What you see from here on is gone after a reload.", tone: "warn" }, sessionId);
    } else if (saved?.transition === "recovered" && sessionId) {
      this.emit(sessionId, "notice", { text: "Runs are being saved again. The part before this was not, so it is missing after a reload.", tone: "warn" });
    }
    return ev;
  }

  /** An event of a chat that OpenCode keeps: it goes to the screen as it is and is logged nowhere. */
  pass(ev: FleetEvent): void {
    if (!this.closed) this.send(ev);
  }

  /** Live subscribers only, never logged (used after a run or project is removed). */
  broadcast(type: string, data: Record<string, unknown>, sessionId?: string): FleetEvent {
    const ev = this.next(sessionId, type, data);
    if (!this.closed && !(sessionId && this.store.getSession(sessionId)?.hidden)) this.send(ev);
    return ev;
  }

  eventsFor(sessionId: string): FleetEvent[] {
    const log = this.store.readCompactedEvents(sessionId);
    const status = this.store.getSession(sessionId)?.status;
    const turnId = status === "running" || status === "attention" ? null : openTurn(log);
    if (!turnId) return log;
    // A full disk can swallow the end of a turn; without one it would look busy for ever.
    const { seq, at } = log.at(-1)!;
    const result = { turnId, word: "STOPPED", line: UNSAVED, reason: UNSAVED, source: "ts", seconds: 0, undo: { ready: false } };
    return [...log, { seq: seq + 0.1, at, sessionId, type: "result", data: result }, { seq: seq + 0.2, at, sessionId, type: "turn.ended", data: { turnId, stopReason: "not_saved" } }];
  }

  eventsPage(sessionId: string, opts: { limit?: number; before?: number } = {}): EventsPage {
    const all = this.eventsFor(sessionId);
    const limit = Number.isFinite(opts.limit) ? Math.min(EVENT_PAGE_MAX, Math.max(1, Math.trunc(opts.limit!))) : EVENT_PAGE_DEFAULT;
    let end = all.length;
    if (opts.before !== undefined && Number.isFinite(opts.before)) {
      const idx = all.findIndex((ev) => ev.seq >= opts.before!);
      if (idx >= 0) end = idx;
    }
    const start = Math.max(0, end - limit);
    const events = all.slice(start, end);
    return {
      events,
      metaEvents: metaBefore(all, start),
      hasEarlier: start > 0,
      oldestSeq: events.length ? events[0].seq : null,
      limit,
      totalEvents: all.length,
    };
  }
}
