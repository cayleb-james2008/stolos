import { compactEvents, type Store } from "./store.ts";
import type { FleetEvent } from "./types.ts";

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

  emit(sessionId: string | undefined, type: string, data: Record<string, unknown>): FleetEvent {
    // Snapshot the payload so later store mutations cannot rewrite an event already emitted or logged.
    const ev: FleetEvent = { seq: ++this.seq, at: Date.now(), sessionId, type, data: structuredClone(data) };
    if (this.disposed) return ev;
    // Late async callbacks must not recreate a log or emit events for a removed run.
    if (sessionId && !this.store.getSession(sessionId)) return ev;
    if (sessionId) this.store.appendEvent(ev);
    for (const fn of this.subs) {
      try {
        fn(ev);
      } catch {
        // subscriber errors must not break the engine
      }
    }
    return ev;
  }

  /** Send an event to live subscribers without persisting it (used after a run or workspace is removed). */
  broadcast(type: string, data: Record<string, unknown>, sessionId?: string): FleetEvent {
    const ev: FleetEvent = { seq: ++this.seq, at: Date.now(), sessionId, type, data: structuredClone(data) };
    if (this.disposed) return ev;
    for (const fn of this.subs) {
      try {
        fn(ev);
      } catch {
        // subscriber errors must not break the engine
      }
    }
    return ev;
  }

  eventsFor(sessionId: string): FleetEvent[] {
    return compactEvents(this.store.readEvents(sessionId));
  }
}
