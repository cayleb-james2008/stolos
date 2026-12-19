import fs from "node:fs";
import path from "node:path";
import type { FleetEvent } from "./types.ts";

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

/** Per-session event log storage, append cache, compaction and tail-window seq scan. */
export class EventLog {
  readonly dir: string;
  private logStates = new Map<string, { size: number; mtimeMs: number }>();
  private mergeCandidates = new Map<string, number>();
  private lastAppendError = "";
  private eventCache = new Map<string, { size: number; mtimeMs: number; events: FleetEvent[] }>();

  constructor(dir: string) {
    this.dir = dir;
  }

  sessionLogPath(sessionId: string): string {
    return path.join(this.dir, "sessions", sessionId + ".jsonl");
  }

  appendEvent(ev: FleetEvent): void {
    try {
      this.appendEventInner(ev);
      this.lastAppendError = "";
    } catch (err) {
      // Logging must never crash the daemon (disk full etc.): drop this append, warn once per error.
      const msg = String((err as Error)?.message || err);
      if (msg !== this.lastAppendError) {
        this.lastAppendError = msg;
        console.error("[fleet-ide] session log append failed (event dropped): " + msg);
      }
    }
  }

  private appendEventInner(ev: FleetEvent): void {
    if (!ev.sessionId) return;
    const file = this.sessionLogPath(ev.sessionId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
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
    fs.appendFileSync(file, prefix + line);
    try {
      const after = fs.statSync(file);
      this.logStates.set(ev.sessionId, { size: after.size, mtimeMs: after.mtimeMs });
    } catch {
      this.logStates.set(ev.sessionId, { size: size + Buffer.byteLength(prefix + line), mtimeMs: before?.mtimeMs ?? 0 });
    }
    if (ev.type === "message.delta" || ev.type === "tool.update") {
      this.mergeCandidates.set(ev.sessionId, (this.mergeCandidates.get(ev.sessionId) || 0) + 1);
    }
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
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, file);
    try {
      const st = fs.statSync(file);
      this.logStates.set(sessionId, { size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      this.logStates.set(sessionId, { size: Buffer.byteLength(body), mtimeMs: 0 });
    }
    return true;
  }

  /** Read a session log. By default returns every event so prompts and turns are never dropped on reload. */
  readEvents(sessionId: string, limit = 0): FleetEvent[] {
    const file = this.sessionLogPath(sessionId);
    let st: fs.Stats;
    try {
      st = fs.statSync(file);
    } catch {
      this.eventCache.delete(sessionId);
      return [];
    }
    const cached = this.eventCache.get(sessionId);
    if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) {
      // Refresh recency so the bounded cache keeps frequently read logs.
      this.eventCache.delete(sessionId);
      this.eventCache.set(sessionId, cached);
      return limit > 0 ? cached.events.slice(-limit) : cached.events.slice();
    }
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      return [];
    }
    const out: FleetEvent[] = [];
    for (const line of text.split("\n").filter(Boolean)) {
      try {
        out.push(JSON.parse(line) as FleetEvent);
      } catch {
        // ignore torn last line
      }
    }
    this.eventCache.set(sessionId, { size: st.size, mtimeMs: st.mtimeMs, events: out });
    while (this.eventCache.size > 32) {
      const oldest = this.eventCache.keys().next().value;
      if (oldest === undefined) break;
      this.eventCache.delete(oldest);
    }
    return limit > 0 ? out.slice(-limit) : out.slice();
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
    this.eventCache.delete(sessionId);
  }
}
