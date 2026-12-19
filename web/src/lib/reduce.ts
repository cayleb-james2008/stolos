import type {
  ConfigOption,
  DiffPreview,
  FleetEvent,
  GateResult,
  PermissionOption,
  PromptImage,
  ToolState,
} from "./types";

export type AgentRole = "user" | "agent" | "thought" | "steer";

export type MessageItem = {
  kind: "message";
  id: string;
  role: AgentRole;
  text: string;
  at: number;
  messageId: string;
  images?: PromptImage[];
};
export type NoticeItem = { kind: "notice"; id: string; text: string; tone: "info" | "warn" | "error"; detail?: string; at: number };
export type PlanItem = { kind: "plan"; id: string; entries: Array<{ content?: string; priority?: string; status?: string }>; at: number };
export type ToolItem = { kind: "tool"; id: string };
export type ProofItem = { kind: "proof"; id: string; gate: GateResult; turnId: string | null; at: number };
export type TranscriptItem = MessageItem | NoticeItem | PlanItem | ToolItem | ProofItem;

export type PermissionReq = {
  requestId: string;
  sessionId: string;
  toolCallId: string | null;
  tool: ToolState | null;
  options: PermissionOption[];
  at: number;
};

export type TurnUsage = { totalTokens?: number; inputTokens?: number; outputTokens?: number; cachedReadTokens?: number } | null;

export type Transcript = {
  items: TranscriptItem[];
  tools: Record<string, ToolState>;
  toolOrder: string[];
  permissions: PermissionReq[];
  gate: GateResult | null;
  usage: { used: number | null; size: number | null };
  lastTurnUsage: TurnUsage;
  running: boolean;
  turnId: string | null;
  stopReason: string | null;
  error: string | null;
  configOptions: ConfigOption[];
  commands: Array<{ name: string; description?: string }>;
  title: string | null;
  ignoredMessageIds: string[];
  seq: number;
};

export function emptyTranscript(): Transcript {
  return {
    items: [],
    tools: {},
    toolOrder: [],
    permissions: [],
    gate: null,
    usage: { used: null, size: null },
    lastTurnUsage: null,
    running: false,
    turnId: null,
    stopReason: null,
    error: null,
    configOptions: [],
    commands: [],
    title: null,
    ignoredMessageIds: [],
    seq: 0,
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
      return { ...next, running: true, turnId: d.turnId || null, gate: null, error: null, stopReason: null, permissions: [] };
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
    case "gate": {
      const g = d.result as GateResult;
      if (!g) return next;
      const proof: ProofItem = {
        kind: "proof",
        id: "g:" + ev.seq,
        gate: g,
        turnId: typeof d.turnId === "string" ? d.turnId : null,
        at: ev.at || g.at || 0,
      };
      return { ...withItem(next, proof), gate: g };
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
        if (text.startsWith("skill discovery warning:")) {
          // Housekeeping noise from fx's skill scan (broken links in ~/.agents/skills): keep the channel clean.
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
      return { ...next, items, toolOrder, tools: { ...next.tools, [id]: tool } };
    }
    case "permission.request": {
      const req: PermissionReq = {
        requestId: String(d.requestId),
        sessionId: String(ev.sessionId || ""),
        toolCallId: d.toolCallId || null,
        tool: (d.tool as ToolState) || null,
        options: Array.isArray(d.options) ? (d.options as PermissionOption[]) : [],
        at: ev.at,
      };
      const exists = next.permissions.some((p) => p.requestId === req.requestId);
      return {
        ...next,
        permissions: exists ? next.permissions.map((p) => (p.requestId === req.requestId ? req : p)) : [...next.permissions, req],
        tools: req.tool && req.tool.toolCallId ? { ...next.tools, [req.tool.toolCallId]: req.tool } : next.tools,
      };
    }
    case "permission.resolved":
      return { ...next, permissions: next.permissions.filter((p) => p.requestId !== d.requestId) };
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
      return "READ";
    case "edit":
      return "EDIT";
    case "delete":
      return "DELETE";
    case "move":
      return "MOVE";
    case "search":
      return "SEARCH";
    case "execute":
      return "SHELL";
    case "think":
      return "THINK";
    case "fetch":
      return "FETCH";
    case "switch_mode":
      return "MODE";
    default:
      return "TOOL";
  }
}

export function diffOf(tool: ToolState | null | undefined): DiffPreview | null {
  return tool && tool.diff ? tool.diff : null;
}
