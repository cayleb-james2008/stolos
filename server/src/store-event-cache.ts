import type fs from "node:fs";
import type { FleetEvent } from "./types.ts";

export type FileStamp = { dev: number; ino: number; size: number; mtimeMs: number; ctimeMs: number };
export type CacheEntry = { stamp: FileStamp; events: FleetEvent[]; sourceBytes: number };
export type CacheTotals = { events: number; sourceBytes: number };
export type CacheLimits = { sessions: number; events: number; sourceBytes: number };

/** Bounds for the full raw-event cache used by readEvents(id, 0). */
export const EVENT_CACHE_LIMITS: CacheLimits = { sessions: 32, events: 20_000, sourceBytes: 8 * 1024 * 1024 };
/** Bounds for the compacted-event cache used by paging and replay. */
export const COMPACTED_CACHE_LIMITS: CacheLimits = { sessions: 8, events: 60_000, sourceBytes: 24 * 1024 * 1024 };

export function stampFor(st: fs.Stats): FileStamp {
  return { dev: st.dev, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs };
}

export function sameStamp(a: FileStamp, b: FileStamp): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}

export function dropCacheEntry(cache: Map<string, CacheEntry>, totals: CacheTotals, sessionId: string): void {
  const old = cache.get(sessionId);
  if (!old) return;
  cache.delete(sessionId);
  totals.events -= old.events.length;
  totals.sourceBytes -= old.sourceBytes;
}

export function putCacheEntry(
  cache: Map<string, CacheEntry>,
  totals: CacheTotals,
  sessionId: string,
  entry: CacheEntry,
  limits: CacheLimits,
): void {
  dropCacheEntry(cache, totals, sessionId);
  // A log that alone exceeds a bound is returned to the caller but not cached.
  if (entry.events.length > limits.events || entry.sourceBytes > limits.sourceBytes) return;
  cache.set(sessionId, entry);
  totals.events += entry.events.length;
  totals.sourceBytes += entry.sourceBytes;
  while (cache.size > limits.sessions || totals.events > limits.events || totals.sourceBytes > limits.sourceBytes) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    dropCacheEntry(cache, totals, oldest);
  }
}

export function touchCacheEntry(cache: Map<string, CacheEntry>, sessionId: string, entry: CacheEntry): void {
  cache.delete(sessionId);
  cache.set(sessionId, entry);
}
