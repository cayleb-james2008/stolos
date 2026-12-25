import fs from "node:fs";
import path from "node:path";
import type { FleetEvent } from "./types.ts";

export const TAIL_CHUNK_BYTES = 64 * 1024;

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

export function parseEventLines(text: string): FleetEvent[] {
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
export function readTailEvents(fd: number, size: number, limit: number): FleetEvent[] {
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

/** Highest event seq persisted across all session logs in `dir`, so a restarted engine keeps seq monotonic. */
export function scanMaxEventSeq(dir: string): number {
  let max = 0;
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return 0;
  }
  const scan = (lines: string[]): boolean => {
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const ev = JSON.parse(lines[i]) as FleetEvent;
        if (typeof ev.seq === "number" && ev.seq > max) max = ev.seq;
        return true;
      } catch {
        // torn last line: try the one before it
      }
    }
    return false;
  };
  for (const name of entries) {
    if (!name.endsWith(".jsonl")) continue;
    const file = path.join(dir, name);
    try {
      const st = fs.statSync(file);
      const size = Math.min(st.size, TAIL_CHUNK_BYTES);
      if (size <= 0) continue;
      const buf = Buffer.alloc(size);
      const fd = fs.openSync(file, "r");
      try {
        fs.readSync(fd, buf, 0, size, st.size - size);
      } finally {
        fs.closeSync(fd);
      }
      if (!scan(buf.toString("utf8").split("\n").filter(Boolean))) {
        // a single event line can exceed the tail window: scan the whole file
        scan(fs.readFileSync(file, "utf8").split("\n").filter(Boolean));
      }
    } catch {
      // unreadable log: ignore
    }
  }
  return max;
}
