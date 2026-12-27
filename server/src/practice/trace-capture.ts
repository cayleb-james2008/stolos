// Zero-cost passive friction capture during turns under <dataDir>/traces/ (~/.local/share/fleet-ide/traces/).
// Detects user corrections, failed-then-fixed checks, Undo clicks, repeated tool errors, token waste,
// and explicit "never repeat this" requests; clusters recurring friction across >= 2 runs.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { redactSecrets } from "../project-memory.ts";
import type { FleetEvent } from "../types.ts";
import { appendPrivateFileSync, ensurePrivateDir } from "../util.ts";

export type FrictionKind = "correction" | "failed_then_fixed" | "undo" | "tool_error" | "token_waste" | "never_repeat";

export type FrictionTrace = {
  id: string;
  at: number;
  kind: FrictionKind;
  sessionId: string;
  turnId: string;
  projectId: string;
  fingerprint: string;
  summary: string;
  details?: Record<string, unknown>;
};

export type FrictionCluster = {
  fingerprint: string;
  kind: FrictionKind;
  projectId: string;
  sessionIds: string[];
  traceIds: string[];
  count: number;
  latestAt: number;
  sample: string;
};

const TOKEN_WASTE_THRESHOLD = 80_000;
const NEVER_REPEAT_RE = /\b(?:never repeat|don't ever do|do not repeat|remember not to|stop doing that|never do this again)\b/i;
const CORRECTION_RE = /^(?:no[,\s.!]|nope\b|wrong\b|actually[,\s]|not like that|don't\b|do not\b|fix that|that broke|revert\b|undo\b)/i;

export function defaultTracesDir(dataDir?: string): string {
  const base = dataDir || path.join(os.homedir(), ".local", "share", "fleet-ide");
  return path.join(base, "traces");
}

function fingerprintOf(kind: FrictionKind, key: string): string {
  const norm = key.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 140);
  const hash = crypto.createHash("sha256").update(kind + ":" + norm).digest("hex").slice(0, 12);
  return `${kind}:${hash}`;
}

export function isNeverRepeatRequest(text: string): boolean {
  return NEVER_REPEAT_RE.test(text.trim());
}

/** Pure passive friction detector over a session's event stream. Zero I/O, zero LLM cost. */
export function detectFrictionFromEvents(
  sessionId: string,
  projectId: string,
  events: FleetEvent[],
  onlyTurnId?: string,
): FrictionTrace[] {
  const out: FrictionTrace[] = [];
  const seen = new Set<string>();
  const push = (kind: FrictionKind, turnId: string, at: number, key: string, summary: string, details?: Record<string, unknown>) => {
    if (onlyTurnId && turnId && turnId !== onlyTurnId) return;
    const fp = fingerprintOf(kind, key);
    const dedup = `${sessionId}|${turnId}|${fp}`;
    if (seen.has(dedup)) return;
    seen.add(dedup);
    out.push({
      id: "tr_" + crypto.createHash("sha256").update(dedup + "|" + at).digest("hex").slice(0, 12),
      at: at || Date.now(),
      kind,
      sessionId,
      turnId,
      projectId,
      fingerprint: fp,
      summary: redactSecrets(summary).replace(/\s+/g, " ").trim().slice(0, 260),
      ...(details ? { details } : {}),
    });
  };

  let curTurn = "";
  let prevHadChanges = false;
  let turnHadChanges = false;
  const failedChecks = new Map<string, { turnId: string; line: string }>();
  const toolFailures = new Map<string, number>();

  for (const ev of events) {
    const d = ev.data || {};
    const tid = typeof d.turnId === "string" && d.turnId ? d.turnId : curTurn;
    if (ev.type === "user.message") {
      curTurn = tid || "t_" + ev.seq;
      toolFailures.clear();
      const text = String(d.text ?? "").trim();
      if (isNeverRepeatRequest(text)) {
        push("never_repeat", curTurn, ev.at, text.slice(0, 100), "Explicit never-repeat instruction: " + text);
      } else if (prevHadChanges && CORRECTION_RE.test(text)) {
        push("correction", curTurn, ev.at, text.slice(0, 100), "User correction after edit: " + text);
      }
      prevHadChanges = turnHadChanges;
      turnHadChanges = false;
    } else if (ev.type === "changes") {
      const files = Array.isArray(d.files) ? d.files : [];
      if (files.length) turnHadChanges = true;
    } else if (ev.type === "check" && typeof d.command === "string") {
      const cmd = d.command.trim().replace(/\s+/g, " ");
      if (d.state === "failed" && d.when !== "before") {
        failedChecks.set(cmd, { turnId: tid, line: String(d.line ?? "") });
      } else if (d.state === "passed" && failedChecks.has(cmd)) {
        const fail = failedChecks.get(cmd)!;
        failedChecks.delete(cmd);
        push("failed_then_fixed", tid || fail.turnId, ev.at, cmd, `Check failed then passed: ${cmd}`, { command: cmd, failure: fail.line });
      }
    } else if (ev.type === "result") {
      const undo = d.undo as { done?: { restored?: string[] } } | undefined;
      if (undo?.done?.restored?.length) {
        push("undo", tid, ev.at, undo.done.restored.join(","), "User undid changes: " + undo.done.restored.join(", "), { restored: undo.done.restored });
      }
    } else if (ev.type === "tool.update") {
      const tool = d.tool as { name?: string; status?: string } | undefined;
      if (tool?.status === "failed" && tool.name) {
        const count = (toolFailures.get(tool.name) ?? 0) + 1;
        toolFailures.set(tool.name, count);
        if (count === 2) {
          push("tool_error", tid, ev.at, tool.name, `Repeated tool failure (${count}x): ${tool.name}`, { tool: tool.name, count });
        }
      }
    } else if (ev.type === "turn.ended") {
      const usage = d.usage as { totalTokens?: number; inputTokens?: number; outputTokens?: number } | undefined;
      const total = Number(usage?.totalTokens ?? (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0)) || 0;
      const failed = d.stopReason === "error" || d.stopReason === "connection_lost";
      if (total >= TOKEN_WASTE_THRESHOLD && (!turnHadChanges || failed)) {
        push("token_waste", tid, ev.at, `${d.stopReason ?? "end"}:${Math.round(total / 10000)}`, `High token spend without verified change (${total} tok)`, { tokens: total, stopReason: d.stopReason });
      }
      prevHadChanges = turnHadChanges;
    }
  }
  return out;
}

/** Append new friction traces for a turn to `<dataDir>/traces/traces.jsonl`. Returns traces written. */
export function captureTurnTrace(
  dataDir: string,
  opts: { sessionId: string; projectId: string; turnId?: string; events: FleetEvent[] },
): FrictionTrace[] {
  const traces = detectFrictionFromEvents(opts.sessionId, opts.projectId, opts.events, opts.turnId);
  if (!traces.length) return [];
  const dir = defaultTracesDir(dataDir);
  ensurePrivateDir(dir);
  const file = path.join(dir, "traces.jsonl");
  for (const trace of traces) appendPrivateFileSync(file, JSON.stringify(trace) + "\n");
  return traces;
}

/** Read recorded passive friction traces, newest first. */
export function readTraces(dataDir: string, opts: { projectId?: string; limit?: number } = {}): FrictionTrace[] {
  const file = path.join(defaultTracesDir(dataDir), "traces.jsonl");
  if (!fs.existsSync(file)) return [];
  const out: FrictionTrace[] = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as FrictionTrace;
      if (opts.projectId && row.projectId !== opts.projectId) continue;
      out.push(row);
    } catch {}
  }
  out.sort((a, b) => b.at - a.at);
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/** Group friction traces by fingerprint and return recurring clusters spanning >= minRuns distinct sessions. */
export function recurringClusters(traces: FrictionTrace[], minRuns = 2): FrictionCluster[] {
  const byFp = new Map<string, { kind: FrictionKind; projectId: string; sessions: Set<string>; traceIds: string[]; latestAt: number; sample: string }>();
  for (const t of traces) {
    const cur = byFp.get(t.fingerprint);
    if (!cur) {
      byFp.set(t.fingerprint, { kind: t.kind, projectId: t.projectId, sessions: new Set([t.sessionId]), traceIds: [t.id], latestAt: t.at, sample: t.summary });
    } else {
      cur.sessions.add(t.sessionId);
      cur.traceIds.push(t.id);
      if (t.at > cur.latestAt) {
        cur.latestAt = t.at;
        cur.sample = t.summary;
      }
    }
  }
  const clusters: FrictionCluster[] = [];
  for (const [fingerprint, c] of byFp) {
    if (c.sessions.size >= minRuns) {
      clusters.push({
        fingerprint, kind: c.kind, projectId: c.projectId,
        sessionIds: [...c.sessions], traceIds: c.traceIds,
        count: c.traceIds.length, latestAt: c.latestAt, sample: c.sample,
      });
    }
  }
  return clusters.sort((a, b) => b.count - a.count || b.latestAt - a.latestAt);
}
