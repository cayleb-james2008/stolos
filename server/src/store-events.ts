import fs from "node:fs";
import path from "node:path";
import type { FleetEvent } from "./types.ts";
import { appendPrivateFileSync, ensurePrivateDir, writePrivateFileSync } from "./util.ts";
import {
  COMPACTED_CACHE_LIMITS,
  EVENT_CACHE_LIMITS,
  dropCacheEntry,
  putCacheEntry,
  sameStamp,
  stampFor,
  touchCacheEntry,
  type CacheEntry,
  type CacheTotals,
} from "./store-event-cache.ts";
import { compactEvents, parseEventLines, readTailEvents, scanMaxEventSeq } from "./store-event-lines.ts";

export { COMPACTED_CACHE_LIMITS, EVENT_CACHE_LIMITS, compactEvents };
export type AppendTransition = "none" | "failed" | "recovered";
export type AppendResult = { ok: boolean; droppedEvents: number; transition: AppendTransition; error?: string };
export type LogStatus = { incomplete: boolean; droppedEvents: number; error: string | null };

/** Per-session event log storage, append cache, compaction and tail-window seq scan. */
export class EventLog {
  readonly dir: string;
  private logStates = new Map<string, { size: number; mtimeMs: number }>();
  private mergeCandidates = new Map<string, number>();
  private lastAppendError = "";
  private loggedAppendError = "";
  private droppedEvents = 0;
  // Both caches are keyed by session id and validated by the file stamp (dev, ino, size,
  // mtimeMs, ctimeMs). Explicit invalidation on append/compact/forget plus stat checks on every
  // read mean a new event or rewrite can never be hidden behind a stale cache entry.
  private eventCache = new Map<string, CacheEntry>();
  private eventTotals: CacheTotals = { events: 0, sourceBytes: 0 };
  private compactedCache = new Map<string, CacheEntry>();
  private compactedTotals: CacheTotals = { events: 0, sourceBytes: 0 };

  constructor(dir: string) {
    this.dir = dir;
  }

  sessionLogPath(sessionId: string): string {
    return path.join(this.dir, "sessions", sessionId + ".jsonl");
  }

  appendEvent(ev: FleetEvent): AppendResult {
    try {
      if (!this.appendEventInner(ev)) {
        return { ok: true, droppedEvents: this.droppedEvents, transition: "none" };
      }
      const recovered = this.droppedEvents;
      this.droppedEvents = 0;
      this.lastAppendError = "";
      this.loggedAppendError = "";
      return { ok: true, droppedEvents: recovered, transition: recovered > 0 ? "recovered" : "none" };
    } catch (err) {
      // Logging must never crash the daemon (disk full etc.): drop this append, warn once per error.
      const msg = String((err as Error)?.message || err);
      const firstFailure = this.droppedEvents === 0;
      this.droppedEvents += 1;
      this.lastAppendError = msg;
      if (msg !== this.loggedAppendError) {
        this.loggedAppendError = msg;
        console.error("[fleet-ide] session log append failed (event dropped): " + msg);
      }
      return {
        ok: false,
        droppedEvents: this.droppedEvents,
        transition: firstFailure ? "failed" : "none",
        error: msg,
      };
    }
  }

  /** Current append failure state; `incomplete` clears on the next successful append. */
  logStatus(): LogStatus {
    const incomplete = this.droppedEvents > 0;
    return {
      incomplete,
      droppedEvents: this.droppedEvents,
      error: incomplete ? this.lastAppendError || null : null,
    };
  }

  private appendEventInner(ev: FleetEvent): boolean {
    if (!ev.sessionId) return false;
    const file = this.sessionLogPath(ev.sessionId);
    ensurePrivateDir(path.dirname(file));
    const line = JSON.stringify(ev) + "\n";
    let size = 0;
    let needTailCheck = true;
    let before: fs.Stats | null = null;
    try {
      before = fs.statSync(file);
      size = before.size;
      const known = this.logStates.get(ev.sessionId);
      if (known && known.size === before.size && known.mtimeMs === before.mtimeMs) needTailCheck = false;
    } catch {
      size = 0;
      needTailCheck = false;
    }
    let prefix = "";
    if (needTailCheck && size > 0) {
      const fd = fs.openSync(file, "r");
      const last = Buffer.alloc(1);
      try {
        fs.readSync(fd, last, 0, 1, size - 1);
      } finally {
        fs.closeSync(fd);
      }
      // A crash (or another writer, even same-size rewrite) can leave a torn last line; terminate it first.
      if (last[0] !== 10) prefix = "\n";
    }
    appendPrivateFileSync(file, prefix + line);
    try {
      const after = fs.statSync(file);
      this.logStates.set(ev.sessionId, { size: after.size, mtimeMs: after.mtimeMs });
    } catch {
      this.logStates.set(ev.sessionId, { size: size + Buffer.byteLength(prefix + line), mtimeMs: before?.mtimeMs ?? 0 });
    }
    // A new event always invalidates both read caches for this session immediately.
    this.invalidateCaches(ev.sessionId);
    if (ev.type === "message.delta" || ev.type === "tool.update") {
      this.mergeCandidates.set(ev.sessionId, (this.mergeCandidates.get(ev.sessionId) || 0) + 1);
    }
    return true;
  }

  /** Rewrite a session log with consecutive deltas/tool updates merged; returns true if it shrank. */
  compactSessionLog(sessionId: string, opts: { force?: boolean; minBytes?: number; minMergeEvents?: number } = {}): boolean {
    const file = this.sessionLogPath(sessionId);
    let text: string;
    try {
      const st = fs.statSync(file);
      if (!opts.force) {
        if (st.size < (opts.minBytes ?? 256 * 1024)) return false;
        if ((this.mergeCandidates.get(sessionId) || 0) < (opts.minMergeEvents ?? 200)) return false;
      }
      text = fs.readFileSync(file, "utf8");
    } catch {
      return false;
    }
    this.mergeCandidates.set(sessionId, 0);
    const events: FleetEvent[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const ev = JSON.parse(line) as FleetEvent;
        if (ev && typeof ev === "object" && typeof ev.seq === "number") events.push(ev);
      } catch {
        // torn or corrupt line: drop it during compaction
      }
    }
    const compacted = compactEvents(events);
    if (compacted.length >= events.length) return false;
    const body = compacted.map((e) => JSON.stringify(e)).join("\n") + "\n";
    const tmp = file + ".compact.tmp";
    ensurePrivateDir(path.dirname(file));
    writePrivateFileSync(tmp, body);
    fs.renameSync(tmp, file);
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      // The temp file was 0600; chmod is a best-effort safeguard.
    }
    try {
      const st = fs.statSync(file);
      this.logStates.set(sessionId, { size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      this.logStates.set(sessionId, { size: Buffer.byteLength(body), mtimeMs: 0 });
    }
    this.invalidateCaches(sessionId);
    return true;
  }

  private invalidateCaches(sessionId: string): void {
    dropCacheEntry(this.eventCache, this.eventTotals, sessionId);
    dropCacheEntry(this.compactedCache, this.compactedTotals, sessionId);
  }

  /** Read a session log. By default returns every event so prompts and turns are never dropped on reload.
   *  With a positive limit only the last `limit` valid events are read (scanned backward); the raw
   *  full-log cache stays bounded by EVENT_CACHE_LIMITS. */
  readEvents(sessionId: string, limit = 0): FleetEvent[] {
    const file = this.sessionLogPath(sessionId);
    let fd: number;
    try {
      fd = fs.openSync(file, "r");
    } catch {
      this.invalidateCaches(sessionId);
      return [];
    }
    try {
      const st = fs.fstatSync(fd);
      const stamp = stampFor(st);
      const cached = this.eventCache.get(sessionId);
      if (cached && sameStamp(cached.stamp, stamp)) {
        touchCacheEntry(this.eventCache, sessionId, cached);
        return limit > 0 ? cached.events.slice(-limit) : cached.events.slice();
      }
      if (limit > 0) {
        dropCacheEntry(this.eventCache, this.eventTotals, sessionId);
        return readTailEvents(fd, st.size, limit);
      }
      let text: string;
      try {
        text = fs.readFileSync(fd, "utf8");
      } catch {
        return [];
      }
      const out = parseEventLines(text);
      putCacheEntry(this.eventCache, this.eventTotals, sessionId, { stamp, events: out, sourceBytes: st.size }, EVENT_CACHE_LIMITS);
      return out.slice();
    } catch {
      this.invalidateCaches(sessionId);
      return [];
    } finally {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }

  /** Read the compacted event log used by paging and replay, cached by file stamp and bounded
   *  by COMPACTED_CACHE_LIMITS. Any append, compaction, external rewrite or removal invalidates it. */
  readCompactedEvents(sessionId: string): FleetEvent[] {
    const file = this.sessionLogPath(sessionId);
    let fd: number;
    try {
      fd = fs.openSync(file, "r");
    } catch {
      dropCacheEntry(this.compactedCache, this.compactedTotals, sessionId);
      return [];
    }
    try {
      const st = fs.fstatSync(fd);
      const stamp = stampFor(st);
      const cached = this.compactedCache.get(sessionId);
      if (cached && sameStamp(cached.stamp, stamp)) {
        touchCacheEntry(this.compactedCache, sessionId, cached);
        return cached.events.slice();
      }
      dropCacheEntry(this.compactedCache, this.compactedTotals, sessionId);
      let text: string;
      try {
        text = fs.readFileSync(fd, "utf8");
      } catch {
        return [];
      }
      const compacted = compactEvents(parseEventLines(text));
      putCacheEntry(this.compactedCache, this.compactedTotals, sessionId, { stamp, events: compacted, sourceBytes: st.size }, COMPACTED_CACHE_LIMITS);
      return compacted.slice();
    } catch {
      dropCacheEntry(this.compactedCache, this.compactedTotals, sessionId);
      return [];
    } finally {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }

  /** Highest event seq persisted across all session logs, so a restarted engine keeps seq monotonic. */
  maxEventSeq(): number {
    return scanMaxEventSeq(path.join(this.dir, "sessions"));
  }

  forget(sessionId: string): void {
    this.logStates.delete(sessionId);
    this.mergeCandidates.delete(sessionId);
    this.invalidateCaches(sessionId);
  }
}
