import type { Store } from "./store.ts";
import type { FleetEvent } from "./types.ts";
import {
  recordCandidates,
  type LessonCandidate,
  type LessonEvidence,
  type LessonStore,
} from "./lessons.ts";
import { evidenceKey, isRecord } from "./lessons-model.ts";
import { filterTraceableCandidates, gateInfo, turnIds, type GateInfo } from "./lessons-trace.ts";
import { oneLine } from "./util.ts";

export { filterTraceableCandidates };

function evidenceFor(
  sessionId: string,
  turnId: string,
  gates: Map<string, GateInfo>,
  extra: Partial<LessonEvidence> = {},
): LessonEvidence {
  const ev: LessonEvidence = { session_id: sessionId, turn_id: turnId };
  const gate = gates.get(turnId);
  if (gate) {
    if (gate.proof) ev.proof = gate.proof;
    if (gate.receipt) ev.receipt = gate.receipt;
  }
  if (extra.file) ev.file = extra.file;
  return ev;
}

function fileFromTool(tool: unknown): string | undefined {
  if (!isRecord(tool) || !isRecord(tool.rawInput)) return undefined;
  const p = tool.rawInput.path;
  const line = tool.rawInput.line;
  if (typeof p === "string" && p.trim() && typeof line === "number" && Number.isInteger(line) && line > 0) {
    return p.trim() + ":" + line;
  }
  return undefined;
}

function normalizedKeyText(text: string): string {
  return oneLine(text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), 80);
}

function addEvidence(list: LessonEvidence[], ev: LessonEvidence): void {
  const key = evidenceKey(ev);
  if (list.some((x) => evidenceKey(x) === key)) return;
  list.push(ev);
}

function pushCandidate(list: LessonCandidate[], c: LessonCandidate): void {
  const existing = list.find((x) => x.key === c.key);
  if (!existing) {
    list.push(c);
    return;
  }
  for (const ev of c.evidence) addEvidence(existing.evidence, ev);
}

/** Build candidates from real session events. Evidence is always taken from those events, never invented. */
export function buildRetroCandidates(sessionId: string, events: FleetEvent[]): LessonCandidate[] {
  const gates = gateInfo(events);
  const out: LessonCandidate[] = [];
  const permissionRequests = new Map<string, { turnId: string; tool: unknown; rejectIds: Set<string> }>();
  const denied: Array<{ turnId: string; tool: unknown }> = [];
  const failedTools: Array<{ turnId: string; tool: unknown }> = [];
  const warnings: Array<{ turnId: string; text: string }> = [];
  const ended: Array<{ turnId: string; stopReason: string; error?: string }> = [];
  let current: string | null = null;
  for (const ev of events) {
    if (!isRecord(ev.data)) continue;
    if (ev.type === "turn.started" && typeof ev.data.turnId === "string") current = ev.data.turnId;
    const turnId = ev.type === "turn.started" || ev.type === "turn.ended" || ev.type === "gate" || ev.type === "user.message"
      ? (typeof ev.data.turnId === "string" && ev.data.turnId ? ev.data.turnId : current)
      : current;
    if (ev.type === "permission.request" && turnId) {
      const id = String(ev.data.requestId || "");
      const options = Array.isArray(ev.data.options) ? ev.data.options : [];
      const rejectIds = new Set<string>();
      for (const o of options) {
        if (!isRecord(o)) continue;
        const optionId = typeof o.optionId === "string" ? o.optionId : "";
        const kind = typeof o.kind === "string" ? o.kind : "";
        if (optionId && (/reject|deny/i.test(optionId) || /reject|deny/i.test(kind))) rejectIds.add(optionId);
      }
      if (id) permissionRequests.set(id, { turnId, tool: ev.data.tool ?? ev.data.toolCall, rejectIds });
    } else if (ev.type === "permission.resolved" && typeof ev.data.requestId === "string") {
      const req = permissionRequests.get(ev.data.requestId);
      const optionId = typeof ev.data.optionId === "string" ? ev.data.optionId : "";
      if (req && ((optionId && (req.rejectIds.has(optionId) || /reject|deny/i.test(optionId))) || (ev.data.optionId === null && ev.data.cancelled !== true))) {
        denied.push(req);
      }
    } else if (ev.type === "tool.update" && turnId && isRecord(ev.data.tool) && ev.data.tool.status === "failed") {
      failedTools.push({ turnId, tool: ev.data.tool });
    } else if (ev.type === "notice" && turnId && ev.data.tone === "warn" && typeof ev.data.text === "string" && ev.data.text.trim()) {
      warnings.push({ turnId, text: ev.data.text.trim() });
    } else if (ev.type === "turn.ended" && turnId) {
      ended.push({
        turnId,
        stopReason: String(ev.data.stopReason || ""),
        error: typeof ev.data.error === "string" ? ev.data.error : undefined,
      });
    }
  }

  for (const [turnId, gate] of gates) {
    if (gate.verdict === "FAILED") {
      pushCandidate(out, {
        key: "gate-failed",
        summary: "Fix failed checks after the last edit before ending the turn.",
        body: "A recorded check failed in this turn. " + gate.proof + "\nReceipt:\n" + gate.receipt +
          "\nRead the failing output, fix the cause, then rerun the check after the final edit.",
        kind: "mechanical",
        scope: "checks",
        evidence: [evidenceFor(sessionId, turnId, gates)],
      });
    } else if (gate.verdict === "NEEDS_CHECK") {
      pushCandidate(out, {
        key: "gate-needs-check",
        summary: "Run a verification check after the last edit, then end the turn.",
        body: "Files changed without a passing check in this turn. " + gate.proof + "\nReceipt:\n" + gate.receipt +
          "\nRun a real test, build, lint, typecheck or script after the last edit before ending the turn.",
        kind: "mechanical",
        scope: "checks",
        evidence: [evidenceFor(sessionId, turnId, gates)],
      });
    }
  }

  for (const w of warnings) {
    const unknown = /unknown acp session\/update variant/i.test(w.text);
    if (unknown) {
      pushCandidate(out, {
        key: "unknown-update",
        summary: "When an unknown ACP session/update variant appears, read the visible notice and report the variant.",
        body: "The engine sent an update Stolos does not know: " + oneLine(w.text, 600) + "\nDo not assume it was handled; report the variant name.",
        kind: "navigation",
        scope: "acp",
        evidence: [evidenceFor(sessionId, w.turnId, gates)],
      });
    } else {
      pushCandidate(out, {
        key: "warning:" + normalizedKeyText(w.text),
        summary: "Read this runtime warning before the next action: " + oneLine(w.text, 100),
        body: "A runtime warning was shown: " + oneLine(w.text, 1000),
        kind: "judgement",
        scope: "runtime",
        evidence: [evidenceFor(sessionId, w.turnId, gates)],
      });
    }
  }

  for (const req of denied) {
    const tool = isRecord(req.tool) ? req.tool : {};
    const label = oneLine(String(tool.title || tool.name || "action"), 100);
    pushCandidate(out, {
      key: "permission-denied",
      summary: "When an approval is denied, stop that action and ask the user how to proceed.",
      body: "The user denied approval for " + label + ". Do not retry the same action silently; explain the next step and ask.",
      kind: "judgement",
      scope: "permissions",
      evidence: [evidenceFor(sessionId, req.turnId, gates, { file: fileFromTool(tool) })],
    });
  }

  for (const f of failedTools) {
    const tool = isRecord(f.tool) ? f.tool : {};
    const label = oneLine(String(tool.title || tool.name || "tool"), 100);
    pushCandidate(out, {
      key: "tool-failed",
      summary: "When a tool step fails, read the error before repeating the same call.",
      body: "A tool step failed: " + label + ". Read its error output, adjust the input, then retry.",
      kind: "mechanical",
      scope: "tools",
      evidence: [evidenceFor(sessionId, f.turnId, gates, { file: fileFromTool(tool) })],
    });
  }

  for (const e of ended) {
    if (e.stopReason === "error") {
      pushCandidate(out, {
        key: "turn-error",
        summary: "When a turn ends with an error, check the run state and the error before retrying.",
        body: "The turn ended with an error" + (e.error ? ": " + oneLine(e.error, 400) : ".") + " Read the error and inspect the run before retrying.",
        kind: "judgement",
        scope: "runtime",
        evidence: [evidenceFor(sessionId, e.turnId, gates)],
      });
    } else if (e.stopReason === "cancelled") {
      pushCandidate(out, {
        key: "turn-cancelled",
        summary: "When a turn is cancelled, start a fresh turn to verify the last edit.",
        body: "The turn was cancelled before a proof was written. Check the last change in a fresh turn so a real check can pass after the final edit.",
        kind: "navigation",
        scope: "runtime",
        evidence: [evidenceFor(sessionId, e.turnId, gates)],
      });
    }
  }

  return out;
}

export function extractRetroCandidates(sessionId: string, events: FleetEvent[]): LessonCandidate[] {
  return filterTraceableCandidates(sessionId, events, buildRetroCandidates(sessionId, events));
}

export function captureSessionLessons(
  store: LessonStore & Pick<Store, "readEvents">,
  sessionId: string,
): { proposed: number; dropped: number } {
  const events = store.readEvents(sessionId);
  if (!events.length) return { proposed: 0, dropped: 0 };
  const raw = buildRetroCandidates(sessionId, events);
  const valid = filterTraceableCandidates(sessionId, events, raw);
  if (!valid.length) return { proposed: 0, dropped: raw.length };
  recordCandidates(store, sessionId, valid);
  return { proposed: valid.length, dropped: raw.length - valid.length };
}

export function captureSessionLessonsSafe(store: LessonStore & Pick<Store, "readEvents">, sessionId: string): void {
  try {
    captureSessionLessons(store, sessionId);
  } catch (err) {
    console.error("[fleet-ide] lesson capture skipped: " + String((err as Error).message || err));
  }
}

export function recordManualRetro(
  store: LessonStore & Pick<Store, "readEvents">,
  sessionId: string,
  note: string,
): { ok: boolean; output: string } {
  const text = note.trim();
  if (!text) return { ok: false, output: "empty lesson" };
  const events = store.readEvents(sessionId);
  const turns = turnIds(events);
  let latest: string | null = null;
  for (const ev of events) {
    if (ev.type === "turn.started" && isRecord(ev.data) && typeof ev.data.turnId === "string") latest = ev.data.turnId;
  }
  if (!latest || !turns.has(latest)) return { ok: false, output: "Lesson dropped: no traceable turn in this session." };
  const gates = gateInfo(events);
  const candidate: LessonCandidate = {
    key: "manual:" + normalizedKeyText(text),
    summary: oneLine(text, 160),
    body: text,
    kind: "judgement",
    scope: "manual",
    evidence: [evidenceFor(sessionId, latest, gates)],
  };
  const valid = filterTraceableCandidates(sessionId, events, [candidate]);
  if (!valid.length) return { ok: false, output: "Lesson dropped: no traceable moment in this session." };
  recordCandidates(store, sessionId, valid);
  return { ok: true, output: "Lesson proposed for review." };
}
