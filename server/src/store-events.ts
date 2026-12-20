import fs from "node:fs";
import path from "node:path";
import type { FleetEvent } from "./types.ts";
import { appendPrivateFileSync, ensurePrivateDir, writePrivateFileSync } from "./util.ts";

/** Merge consecutive streamed deltas and repeated tool updates without changing the final transcript state. */
export function compactEvents(events: FleetEvent[]): FleetEvent[] {
  const out: FleetEvent[] = [];
  let turnId = "";
  let pendingDelta: FleetEvent | null = null;
  let pendingDeltaKey = "";
  let pendingTool: FleetEvent | null = null;
  let pendingToolId = "";
  const flushDelta = () => {
    if (pendingDelta) out.push(pendingDelta);
    pendingDelta = null;
    pendingDeltaKey = "";
  };
  const flushTool = () => {
    if (pendingTool) out.push(pendingTool);
    pendingTool = null;
    pendingToolId = "";
  };
  for (const ev of events) {
    if (ev.type === "message.delta") {
      flushTool();
      const d = ev.data || {};
      const key = turnId + "|" + String(d.role || "") + "|" + String(d.messageId || "");
      if (pendingDelta && pendingDeltaKey === key) {
        pendingDelta = { ...ev, data: { ...ev.data, text: String(pendingDelta.data.text ?? "") + String(d.text ?? "") } };
      } else {
        flushDelta();
        pendingDelta = { ...ev, data: { ...ev.data } };
        pendingDeltaKey = key;
      }
      continue;
    }
    flushDelta();
    if (ev.type === "tool.update") {
      const id = String((ev.data as { tool?: { toolCallId?: string } } | undefined)?.tool?.toolCallId || "");
      if (id && pendingTool && pendingToolId === id) {
        pendingTool = ev;
      } else {
        flushTool();
        pendingTool = ev;
        pendingToolId = id;
      }
      continue;
    }
    flushTool();
    if (ev.type === "turn.started") turnId = String(ev.data?.turnId || "turn");
    else if (ev.type === "turn.ended") turnId = "";
    out.push(ev);
  }
  flushDelta();
  flushTool();
  return out;
}

export type AppendTransition = "none" | "failed" | "recovered";
export type AppendResult = { ok: boolean; droppedEvents: number; transition: AppendTransition; error?: string };
export type LogStatus = { incomplete: boolean; droppedEvents: number; error: string | null };

type FileStamp = { dev: number; ino: number; size: number; mtimeMs: number; ctimeMs: number };
type CacheEntry = { stamp: FileStamp; events: FleetEvent[]; sourceBytes: number };
type CacheTotals = { events: number; sourceBytes: number };

/** Bounds for the full raw-event cache used by readEvents(id, 0). */
export const EVENT_CACHE_LIMITS = { sessions: 32, events: 20_000, sourceBytes: 8 * 1024 * 1024 };
/** Bounds for the compacted-event cache used by paging and replay. */
export const COMPACTED_CACHE_LIMITS = { sessions: 8, events: 60_000, sourceBytes: 24 * 1024 * 1024 };
const TAIL_CHUNK_BYTES = 64 * 1024;

function stampFor(st: fs.Stats): FileStamp {
  return { dev: st.dev, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs };
}

function sameStamp(a: FileStamp, b: FileStamp): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}

function parseEventLines(text: string): FleetEvent[] {
  const out: FleetEvent[] = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line) as FleetEvent);
    } catch {
      // ignore torn or corrupt lines, matching the old whole-file reader
    }
  }
  return out;
}

/** Read only the last `limit` valid JSONL events by scanning backward in bounded chunks.
 *  Memory is bounded by the requested tail plus one line (a single event line). */
function readTailEvents(fd: number, size: number, limit: number): FleetEvent[] {
  if (size <= 0 || limit <= 0) return [];
  const found: FleetEvent[] = [];
  let pos = size;
  let carry: Buffer = Buffer.alloc(0);
  while (pos > 0 && found.length < limit) {
    const readSize = Math.min(TAIL_CHUNK_BYTES, pos);
    pos -= readSize;
    const chunk = Buffer.allocUnsafe(readSize);
    const bytesRead = fs.readSync(fd, chunk, 0, readSize, pos);
    if (bytesRead <= 0) break;
    const piece = bytesRead === readSize ? chunk : chunk.subarray(0, bytesRead);
    const buf = carry.length ? Buffer.concat([piece, carry]) : piece;
    let end = buf.length;
    while (end > 0 && found.length < limit) {
      const nl = buf.lastIndexOf(10, end - 1);
      if (nl < 0) break;
      const line = buf.subarray(nl + 1, end);
      end = nl;
      if (line.length > 0) {
        try {
          found.push(JSON.parse(line.toString("utf8")) as FleetEvent);
        } catch {
          // ignore torn or corrupt lines, matching the old whole-file reader
        }
      }
    }
    carry = end > 0 ? Buffer.from(buf.subarray(0, end)) : Buffer.alloc(0);
  }
  if (carry.length > 0 && found.length < limit) {
    try {
      found.push(JSON.parse(carry.toString("utf8")) as FleetEvent);
    } catch {
      // ignore a corrupt first/torn line
    }
  }
  found.reverse();
  return found;
}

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

  private dropCacheEntry(cache: Map<string, CacheEntry>, totals: CacheTotals, sessionId: string): void {
    const old = cache.get(sessionId);
    if (!old) return;
    cache.delete(sessionId);
    totals.events -= old.events.length;
    totals.sourceBytes -= old.sourceBytes;
  }

  private invalidateCaches(sessionId: string): void {
    this.dropCacheEntry(this.eventCache, this.eventTotals, sessionId);
    this.dropCacheEntry(this.compactedCache, this.compactedTotals, sessionId);
  }

  private putCacheEntry(
    cache: Map<string, CacheEntry>,
    totals: CacheTotals,
    sessionId: string,
    entry: CacheEntry,
    limits: { sessions: number; events: number; sourceBytes: number },
  ): void {
    this.dropCacheEntry(cache, totals, sessionId);
    // A log that alone exceeds a bound is returned to the caller but not cached.
    if (entry.events.length > limits.events || entry.sourceBytes > limits.sourceBytes) return;
    cache.set(sessionId, entry);
    totals.events += entry.events.length;
    totals.sourceBytes += entry.sourceBytes;
    while (cache.size > limits.sessions || totals.events > limits.events || totals.sourceBytes > limits.sourceBytes) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      this.dropCacheEntry(cache, totals, oldest);
    }
  }

  private touchCacheEntry(cache: Map<string, CacheEntry>, sessionId: string, entry: CacheEntry): void {
    cache.delete(sessionId);
    cache.set(sessionId, entry);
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
        this.touchCacheEntry(this.eventCache, sessionId, cached);
        return limit > 0 ? cached.events.slice(-limit) : cached.events.slice();
      }
      if (limit > 0) {
        this.dropCacheEntry(this.eventCache, this.eventTotals, sessionId);
        return readTailEvents(fd, st.size, limit);
      }
      let text: string;
      try {
        text = fs.readFileSync(fd, "utf8");
      } catch {
        return [];
      }
      const out = parseEventLines(text);
      this.putCacheEntry(this.eventCache, this.eventTotals, sessionId, { stamp, events: out, sourceBytes: st.size }, EVENT_CACHE_LIMITS);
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
      this.dropCacheEntry(this.compactedCache, this.compactedTotals, sessionId);
      return [];
    }
    try {
      const st = fs.fstatSync(fd);
      const stamp = stampFor(st);
      const cached = this.compactedCache.get(sessionId);
      if (cached && sameStamp(cached.stamp, stamp)) {
        this.touchCacheEntry(this.compactedCache, sessionId, cached);
        return cached.events.slice();
      }
      this.dropCacheEntry(this.compactedCache, this.compactedTotals, sessionId);
      let text: string;
      try {
        text = fs.readFileSync(fd, "utf8");
      } catch {
        return [];
      }
      const compacted = compactEvents(parseEventLines(text));
      this.putCacheEntry(this.compactedCache, this.compactedTotals, sessionId, { stamp, events: compacted, sourceBytes: st.size }, COMPACTED_CACHE_LIMITS);
      return compacted.slice();
    } catch {
      this.dropCacheEntry(this.compactedCache, this.compactedTotals, sessionId);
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
    let max = 0;
    const dir = path.join(this.dir, "sessions");
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return 0;
    }
    for (const name of entries) {
      if (!name.endsWith(".jsonl")) continue;
      const file = path.join(dir, name);
      try {
        const st = fs.statSync(file);
        const size = Math.min(st.size, 64 * 1024);
        if (size <= 0) continue;
        const buf = Buffer.alloc(size);
        const fd = fs.openSync(file, "r");
        try {
          fs.readSync(fd, buf, 0, size, st.size - size);
        } finally {
          fs.closeSync(fd);
        }
        const lines = buf.toString("utf8").split("\n").filter(Boolean);
        let parsed = false;
        for (let i = lines.length - 1; i >= 0; i--) {
          try {
            const ev = JSON.parse(lines[i]) as FleetEvent;
            if (typeof ev.seq === "number" && ev.seq > max) max = ev.seq;
            parsed = true;
            break;
          } catch {
            // torn last line: try the one before it
          }
        }
        if (!parsed) {
          // a single event line can exceed the tail window: scan the whole file
          const all = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
          for (let i = all.length - 1; i >= 0; i--) {
            try {
              const ev = JSON.parse(all[i]) as FleetEvent;
              if (typeof ev.seq === "number" && ev.seq > max) max = ev.seq;
              break;
            } catch {
              // torn last line: try the one before it
            }
          }
        }
      } catch {
        // unreadable log: ignore
      }
    }
    return max;
  }

  forget(sessionId: string): void {
    this.logStates.delete(sessionId);
    this.mergeCandidates.delete(sessionId);
    this.invalidateCaches(sessionId);
  }
}
