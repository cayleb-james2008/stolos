import type { DiffPreview, FleetEvent, GateResult, PermissionOption, PromptImage, ToolState, TurnUndoResult } from "./types";
import type {
  AgentRole,
  ContinuationItem,
  MessageItem,
  NoticeItem,
  PermissionReq,
  PlanItem,
  ProofItem,
  RepairAttemptInfo,
  RepairFailure,
  RepairItem,
  ToolItem,
  Transcript,
  TranscriptItem,
  TurnUsage,
} from "./transcript";

export type {
  AgentRole,
  ContinuationItem,
  MessageItem,
  NoticeItem,
  PermissionReq,
  PlanItem,
  ProofItem,
  RepairAttemptInfo,
  RepairFailure,
  RepairItem,
  ToolItem,
  Transcript,
  TranscriptItem,
  TurnUsage,
} from "./transcript";

function undoReceiptLines(result: TurnUndoResult): string[] {
  const lines = ["undo status " + result.status];
  for (const p of result.restored) lines.push("undo restored " + encodeURIComponent(p));
  for (const item of result.notRestored) {
    lines.push("undo not_restored " + encodeURIComponent(item.path) + " " + encodeURIComponent(item.reason));
  }
  return lines;
}

function appendUndoReceipt(receiptText: string, result: TurnUndoResult): string {
  if (/\nundo status /.test("\n" + (receiptText || ""))) return receiptText;
  const base = (receiptText || "").replace(/\s+$/, "");
  return (base ? base + "\n" : "") + undoReceiptLines(result).join("\n") + "\n";
}

function applyUndoToGate(gate: GateResult, result: TurnUndoResult): GateResult {
  return {
    ...gate,
    undo: {
      files: gate.undo?.files || result.restored,
      notRestorable: gate.undo?.notRestorable || result.notRestored,
      result,
    },
    receiptText: appendUndoReceipt(gate.receiptText, result),
  };
}

export function emptyTranscript(): Transcript {
  return {
    items: [], tools: {}, toolOrder: [], toolEventSeq: {}, permissions: [], lastPolicy: null,
    gate: null, done_contract: null, usage: { used: null, size: null }, lastTurnUsage: null,
    running: false, turnId: null, stopReason: null, error: null, configOptions: [], commands: [],
    title: null, ignoredMessageIds: [], seq: 0,
  };
}

function withItem(t: Transcript, item: TranscriptItem): Transcript {
  return { ...t, items: [...t.items, item] };
}
function updateMessage(t: Transcript, id: string, text: string): Transcript | null {
  let found = false;
  const items = t.items.map((it) => {
    if (it.kind === "message" && it.id === id) {
      found = true;
      return { ...it, text: it.text + text };
    }
    return it;
  });
  return found ? { ...t, items } : null;
}

function isBrokenOnlySkillDiscoveryWarning(text: string): boolean {
  if (!text.startsWith("skill discovery warning:")) return false;
  const matches = [...text.matchAll(/candidate "([^"]+)" was skipped because ([^;]+)/g)];
  return matches.length > 0 && matches.every((m) => /linked skill directory could not be resolved/i.test(m[2]));
}

export function applyEvent(t: Transcript, ev: FleetEvent): Transcript {
  const d = ev.data || {};
  let next: Transcript = { ...t, seq: Math.max(t.seq, ev.seq || 0) };
  switch (ev.type) {
    case "user.message": {
      if (typeof d.text !== "string") return next;
      const allowedImageTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
      const images: PromptImage[] = Array.isArray(d.images)
        ? d.images
            .filter(
              (img: unknown) =>
                img &&
                typeof img === "object" &&
                typeof (img as { mimeType?: unknown }).mimeType === "string" &&
                allowedImageTypes.has(((img as { mimeType: string }).mimeType || "").toLowerCase()) &&
                typeof (img as { data?: unknown }).data === "string" &&
                /^[A-Za-z0-9+/]+={0,2}$/.test((img as { data: string }).data),
            )
            .map((img: { mimeType: string; data: string; name?: string }) => ({
              mimeType: img.mimeType.toLowerCase(),
              data: img.data,
              ...(typeof img.name === "string" && img.name ? { name: img.name } : {}),
            }))
        : [];
      return withItem(next, {
        kind: "message",
        id: "u:" + ev.seq,
        role: "user",
        text: d.text,
        at: ev.at,
        messageId: "",
        ...(images.length ? { images } : {}),
      });
    }
    case "turn.steered": {
      if (typeof d.text !== "string") return next;
      return withItem(next, { kind: "message", id: "u:" + ev.seq, role: "steer", text: d.text, at: ev.at, messageId: "" });
    }
    case "turn.started":
      return { ...next, running: true, turnId: d.turnId || null, gate: null, done_contract: null, error: null, stopReason: null, permissions: [] };
    case "turn.ended": {
      next = {
        ...next,
        running: false,
        stopReason: d.stopReason || null,
        lastTurnUsage: d.usage || null,
        permissions: [],
        error: d.error ? String(d.error) : next.error,
      };
      if (d.stopReason === "connection_lost") {
        next = withItem(next, {
          kind: "notice",
          id: "n:" + ev.seq,
          text: "The fx engine disconnected before the turn finished.",
          tone: "error",
          at: ev.at,
        });
      }
      return next;
    }
    case "done_contract": {
      const contract = d.done_contract as Transcript["done_contract"];
      if (!contract || typeof contract !== "object") return next;
      return { ...next, done_contract: contract };
    }
    case "gate": {
      const g = d.result as GateResult;
      if (!g) return next;
      const turnId = typeof d.turnId === "string" ? d.turnId : null;
      const existingIndex = turnId
        ? next.items.findIndex((it) => it.kind === "proof" && it.turnId === turnId)
        : -1;
      if (existingIndex >= 0) {
        const previous = next.items[existingIndex] as ProofItem;
        const incoming =
          !g.undo && previous.gate.undo
            ? {
                ...g,
                undo: previous.gate.undo,
                receiptText: previous.gate.undo.result ? appendUndoReceipt(g.receiptText, previous.gate.undo.result) : g.receiptText,
              }
            : g;
        const proof: ProofItem = {
          ...previous,
          gate: incoming,
          at: ev.at || g.at || previous.at,
        };
        const items = next.items.map((it, i) => (i === existingIndex ? proof : it));
        const isLatestProof = existingIndex === next.items.length - 1;
        return {
          ...next,
          items,
          gate: isLatestProof ? incoming : next.gate,
          done_contract: isLatestProof ? g.done_contract || previous.gate.done_contract || next.done_contract || null : next.done_contract,
        };
      }
      const proof: ProofItem = {
        kind: "proof",
        id: "g:" + ev.seq,
        gate: g,
        turnId,
        at: ev.at || g.at || 0,
      };
      return { ...withItem(next, proof), gate: g, done_contract: g.done_contract || next.done_contract || null };
    }
    case "continuation": {
      const item: ContinuationItem = {
        kind: "continuation",
        id: "c:" + ev.seq,
        turnId: String(d.turnId || ""),
        ...(typeof d.fromTurnId === "string" && d.fromTurnId ? { fromTurnId: d.fromTurnId } : {}),
        index: Number.isFinite(Number(d.index)) ? Number(d.index) : 1,
        max: Number.isFinite(Number(d.max)) ? Number(d.max) : 3,
        label: typeof d.label === "string" && d.label.trim() ? d.label.trim() : "next step",
        at: ev.at,
      };
      return withItem(next, item);
    }
    case "repair": {
      const f = d.failure && typeof d.failure === "object" ? (d.failure as Record<string, unknown>) : {};
      const failure: RepairFailure = {
        command: typeof f.command === "string" ? f.command : "check",
        exitCode: typeof f.exitCode === "number" ? f.exitCode : null,
        outputTail: typeof f.outputTail === "string" ? f.outputTail : "",
      };
      const previousAttempts: RepairAttemptInfo[] = Array.isArray(d.previousAttempts)
        ? d.previousAttempts
            .filter((p: unknown): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
            .map((p: Record<string, unknown>) => ({
              attempt: Number(p.attempt) || 0,
              edited: Array.isArray(p.edited) ? p.edited.filter((x: unknown): x is string => typeof x === "string") : [],
              command: typeof p.command === "string" ? p.command : "check",
              exitCode: typeof p.exitCode === "number" ? p.exitCode : null,
              outputTail: typeof p.outputTail === "string" ? p.outputTail : "",
            }))
        : [];
      const item: RepairItem = {
        kind: "repair",
        id: "r:" + ev.seq,
        turnId: String(d.turnId || ""),
        ...(typeof d.fromTurnId === "string" && d.fromTurnId ? { fromTurnId: d.fromTurnId } : {}),
        attempt: Number.isFinite(Number(d.attempt)) ? Number(d.attempt) : 1,
        max: Number.isFinite(Number(d.max)) ? Number(d.max) : 2,
        failure,
        previousAttempts,
        at: ev.at,
      };
      return withItem(next, item);
    }
    case "turn.undone": {
      const turnId = typeof d.turnId === "string" ? d.turnId : "";
      const result = d.result as TurnUndoResult | undefined;
      if (!turnId || !result) return next;
      let updatedGate: GateResult | null = null;
      let updatedProofIndex = -1;
      const items = next.items.map((it, i) => {
        if (it.kind !== "proof" || it.turnId !== turnId) return it;
        const gate = applyUndoToGate(it.gate, result);
        updatedGate = gate;
        updatedProofIndex = i;
        return { ...it, gate };
      });
      if (!updatedGate) return next;
      const hasLaterProof = next.items.some((it, i) => i > updatedProofIndex && it.kind === "proof");
      return { ...next, items, gate: hasLaterProof ? next.gate : updatedGate };
    }
    case "message.delta": {
      const role = String(d.role || "");
      const messageId = String(d.messageId || "");
      const text = String(d.text ?? "");
      if (!text) return next;
      if (role === "user") return next;
      if (role === "agent") {
        if (messageId && next.ignoredMessageIds.includes(messageId)) return next;
        // Scope streamed ids by turn: a resumed engine can reuse a message id across turns.
        const id = "m:" + (next.turnId || "") + ":" + (messageId || "anon");
        if (!messageId) {
          // fall back to appending to the last agent message when ids are missing
          const last = [...next.items].reverse().find((it) => it.kind === "message" && it.role === "agent");
          if (last) {
            const updated = updateMessage(next, last.id, text);
            return updated || next;
          }
        }
        const updated = next.items.some((it) => it.id === id) ? updateMessage(next, id, text) : null;
        if (updated) return updated;
        if (isBrokenOnlySkillDiscoveryWarning(text)) {
          // Legacy stored records of fx's broken-link scan; the server now reports these once as a plain notice.
          // Real loading errors are not hidden.
          return messageId ? { ...next, ignoredMessageIds: [...next.ignoredMessageIds, messageId] } : next;
        }
        return withItem(next, { kind: "message", id, role: "agent", text, at: ev.at, messageId });
      }
      if (role === "thought") {
        const id = "th:" + (next.turnId || "") + ":" + (messageId || "anon");
        const updated = next.items.some((it) => it.id === id) ? updateMessage(next, id, text) : null;
        if (updated) return updated;
        return withItem(next, { kind: "message", id, role: "thought", text, at: ev.at, messageId });
      }
      return next;
    }
    case "tool.call":
    case "tool.update": {
      const tool = d.tool as ToolState | undefined;
      if (!tool || !tool.toolCallId) return next;
      const id = tool.toolCallId;
      const existing = next.tools[id];
      let items = next.items;
      let toolOrder = next.toolOrder;
      if (!existing) {
        items = [...items, { kind: "tool" as const, id: "t:" + id }];
        toolOrder = [...toolOrder, id];
      }
      return { ...next, items, toolOrder, tools: { ...next.tools, [id]: tool }, toolEventSeq: { ...next.toolEventSeq, [id]: ev.seq } };
    }
    case "permission.request": {
      const doorClass = d.doorClass === "reversible" || d.doorClass === "one-way" || d.doorClass === "read-only" ? d.doorClass : undefined;
      const doorReason = typeof d.doorReason === "string" && d.doorReason ? d.doorReason : undefined;
      const mode = d.mode === "ask" || d.mode === "auto" || d.mode === "full-access" ? d.mode : undefined;
      const reversibleFiles = Array.isArray(d.reversibleFiles)
        ? d.reversibleFiles.filter((f: unknown): f is string => typeof f === "string").slice(0, 20)
        : undefined;
      const rawCovers = d.grantCovers && typeof d.grantCovers === "object" && !Array.isArray(d.grantCovers) ? (d.grantCovers as Record<string, unknown>) : null;
      const grantCovers = rawCovers &&
        typeof rawCovers.edits === "boolean" &&
        typeof rawCovers.checks === "boolean" &&
        typeof rawCovers.shellWrites === "boolean"
        ? {
            edits: rawCovers.edits,
            checks: rawCovers.checks,
            shellWrites: rawCovers.shellWrites,
            ...(Array.isArray(rawCovers.checkCommands)
              ? { checkCommands: rawCovers.checkCommands.filter((c: unknown): c is string => typeof c === "string").slice(0, 5) }
              : {}),
          }
        : undefined;
      const req: PermissionReq = {
        requestId: String(d.requestId),
        sessionId: String(ev.sessionId || ""),
        toolCallId: d.toolCallId || null,
        tool: (d.tool as ToolState) || null,
        options: Array.isArray(d.options) ? (d.options as PermissionOption[]) : [],
        ...(doorClass ? { doorClass } : {}),
        ...(doorReason ? { doorReason } : {}),
        ...(mode ? { mode } : {}),
        ...(reversibleFiles && reversibleFiles.length ? { reversibleFiles } : {}),
        ...(grantCovers ? { grantCovers } : {}),
        at: ev.at,
      };
      const exists = next.permissions.some((p) => p.requestId === req.requestId);
      return {
        ...next,
        permissions: exists ? next.permissions.map((p) => (p.requestId === req.requestId ? req : p)) : [...next.permissions, req],
        tools: req.tool && req.tool.toolCallId ? { ...next.tools, [req.tool.toolCallId]: req.tool } : next.tools,
      };
    }
    case "permission.resolved": {
      const source = d.source === "rattle" || d.source === "ts" ? d.source : null;
      const permissions = next.permissions.filter((p) => p.requestId !== d.requestId);
      if (!source) return { ...next, permissions };
      const policyHash = typeof d.policyHash === "string" && d.policyHash.trim() ? d.policyHash : undefined;
      return {
        ...next,
        permissions,
        lastPolicy: {
          source,
          ...(policyHash ? { policyHash } : {}),
          ...(typeof d.requestId === "string" ? { requestId: d.requestId } : {}),
          at: ev.at,
        },
      };
    }
    case "usage":
      return { ...next, usage: { used: d.used ?? null, size: d.size ?? null } };
    case "config":
      if (Array.isArray(d.configOptions)) return { ...next, configOptions: d.configOptions };
      return next;
    case "commands":
      return { ...next, commands: Array.isArray(d.commands) ? d.commands : [] };
    case "session.info":
      return { ...next, title: typeof d.title === "string" ? d.title : next.title };
    case "notice":
      return withItem(next, {
        kind: "notice",
        id: "n:" + ev.seq,
        text: String(d.text || ""),
        tone: d.tone === "error" || d.tone === "danger" ? "error" : d.tone === "warn" || d.tone === "warning" ? "warn" : "info",
        at: ev.at,
      });
    case "session.error":
      return {
        ...withItem(next, { kind: "notice", id: "n:" + ev.seq, text: String(d.message || "Session error"), tone: "error", at: ev.at }),
        running: false,
        error: String(d.message || "Session error"),
      };
    case "plan":
      return withItem(next, { kind: "plan", id: "plan:" + (ev.sessionId || "") + ":" + ev.seq, entries: d.entries || [], at: ev.at });
    case "session.created":
    case "session.updated": {
      const s = d.session;
      if (!s) return next;
      let out = next;
      if (typeof s.title === "string" && s.title) out = { ...out, title: s.title };
      if (ev.type === "session.created" && Array.isArray(d.configOptions) && d.configOptions.length && out.configOptions.length === 0) {
        out = { ...out, configOptions: d.configOptions };
      }
      return out;
    }
    default:
      return next;
  }
}

export function reduceEvents(events: FleetEvent[]): Transcript {
  let t = emptyTranscript();
  for (const ev of events) t = applyEvent(t, ev);
  return t;
}

/** Find the active (unresolved) permission for display, preferring the first requested. */
export function activePermission(t: Transcript): PermissionReq | null {
  return t.permissions.length ? t.permissions[0] : null;
}

export function toolKindLabel(kind: string | undefined): string {
  switch (kind) {
    case "read":
      return "Read";
    case "edit":
      return "Edit";
    case "delete":
      return "Delete";
    case "move":
      return "Move";
    case "search":
      return "Search";
    case "execute":
      return "Shell";
    case "think":
      return "Think";
    case "fetch":
      return "Fetch";
    case "switch_mode":
      return "Mode";
    default:
      return "Tool";
  }
}

export function diffOf(tool: ToolState | null | undefined): DiffPreview | null {
  return tool && tool.diff ? tool.diff : null;
}
