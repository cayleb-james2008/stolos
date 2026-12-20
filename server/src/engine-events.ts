import type { Store } from "./store.ts";
import type { FleetEvent } from "./types.ts";
import { oneLine } from "./util.ts";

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

const META_TYPES = new Set(["commands", "usage", "config", "gate"]);

/** Metadata from before the page that replay needs: every commands list and the latest usage/config/gate. */
function metaBefore(all: FleetEvent[], start: number): FleetEvent[] {
  if (start <= 0) return [];
  const out: FleetEvent[] = [];
  const latest = new Map<string, FleetEvent>();
  for (const ev of all.slice(0, start)) {
    if (ev.type === "commands") out.push(ev);
    else if (META_TYPES.has(ev.type)) latest.set(ev.type, ev);
  }
  for (const ev of latest.values()) out.push(ev);
  return out.sort((a, b) => a.seq - b.seq);
}

export class EngineEvents {
  readonly store: Store;
  protected subs = new Set<(ev: FleetEvent) => void>();
  protected seq = 0;
  protected disposed = false;

  constructor(store: Store) {
    this.store = store;
  }

  subscribe(fn: (ev: FleetEvent) => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private nextEvent(sessionId: string | undefined, type: string, data: Record<string, unknown>): FleetEvent {
    // Snapshot the payload so later store mutations cannot rewrite an event already emitted or logged.
    return { seq: ++this.seq, at: Date.now(), sessionId, type, data: structuredClone(data) };
  }

  private dispatch(ev: FleetEvent): void {
    for (const fn of this.subs) {
      try {
        fn(ev);
      } catch {
        // subscriber errors must not break the engine
      }
    }
  }

  private warnLogFailure(sessionId: string | undefined, error: string): void {
    const detail = oneLine(error, 180);
    this.broadcast(
      "notice",
      {
        text: `Session log write failed${detail ? " (" + detail + ")" : ""}. Live events are not being saved and will be missing after reload.`,
        tone: "warn",
      },
      sessionId,
    );
  }

  private emitLogRecovery(sessionId: string, droppedEvents: number): void {
    const count = `${droppedEvents} earlier event${droppedEvents === 1 ? " was" : "s were"}`;
    const notice = this.nextEvent(sessionId, "notice", {
      text: `Session log is saving again. ${count} not saved, so this run is incomplete after reload.`,
      tone: "warn",
    });
    const result = this.store.appendEvent(notice);
    if (result.ok) this.dispatch(notice);
    else this.warnLogFailure(sessionId, result.error || "unknown error");
  }

  emit(sessionId: string | undefined, type: string, data: Record<string, unknown>): FleetEvent {
    const ev = this.nextEvent(sessionId, type, data);
    if (this.disposed) return ev;
    // Late async callbacks must not recreate a log or emit events for a removed run.
    if (sessionId && !this.store.getSession(sessionId)) return ev;
    const result = sessionId ? this.store.appendEvent(ev) : null;
    this.dispatch(ev);
    if (result?.transition === "failed") this.warnLogFailure(sessionId, result.error || "unknown error");
    else if (result?.transition === "recovered" && sessionId) this.emitLogRecovery(sessionId, result.droppedEvents);
    return ev;
  }

  /** Send an event to live subscribers without persisting it (used after a run or workspace is removed). */
  broadcast(type: string, data: Record<string, unknown>, sessionId?: string): FleetEvent {
    const ev = this.nextEvent(sessionId, type, data);
    if (this.disposed) return ev;
    this.dispatch(ev);
    return ev;
  }

  eventsFor(sessionId: string): FleetEvent[] {
    // Cached compacted log keyed by the file stamp; invalidated on append/compact/forget.
    return this.store.readCompactedEvents(sessionId);
  }

  /** Return one bounded page of compacted events, newest page by default. */
  eventsPage(sessionId: string, opts: { limit?: number; before?: number } = {}): EventsPage {
    const all = this.eventsFor(sessionId);
    const rawLimit = opts.limit;
    const limit = Number.isFinite(rawLimit)
      ? Math.min(EVENT_PAGE_MAX, Math.max(1, Math.trunc(rawLimit as number)))
      : EVENT_PAGE_DEFAULT;
    let end = all.length;
    if (opts.before !== undefined && Number.isFinite(opts.before)) {
      const idx = all.findIndex((ev) => ev.seq >= (opts.before as number));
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
