// Convert the Fleet transcript store into assistant-ui thread messages.
import type { ThreadMessageLike } from "@assistant-ui/react";
import type { MessageItem, Transcript } from "@/lib/reduce";

/* ---------- transcript -> ThreadMessageLike[] ---------- */

function buildMessages(transcript: Transcript): ThreadMessageLike[] {
  const out: ThreadMessageLike[] = [];
  let assistant: { id: string; parts: any[]; at: number } | null = null;
  let lastAt = Date.now();

  const ensureAssistant = (seedId: string, at: number) => {
    if (!assistant) {
      assistant = { id: "a:" + seedId, parts: [], at };
      out.push({ role: "assistant", id: assistant.id, content: assistant.parts as never, createdAt: new Date(at) });
    }
    return assistant;
  };

  for (const it of transcript.items) {
    if ("at" in it && typeof (it as { at?: number }).at === "number") lastAt = (it as { at: number }).at;
    if (it.kind === "message") {
      const item = it as MessageItem;
      if (item.role === "user" || item.role === "steer") {
        assistant = null;
        const parts: any[] = [];
        if (item.role === "steer") parts.push({ type: "data-steer", data: {} });
        if (item.images?.length) parts.push({ type: "data-user-images", data: { images: item.images } });
        if (item.text) parts.push({ type: "text", text: item.text });
        out.push({ role: "user", id: item.id, content: parts as never, createdAt: new Date(item.at) });
      } else if (item.role === "agent") {
        const a = ensureAssistant(item.id, item.at);
        a.parts.push({ type: "text", text: item.text });
      } else if (item.role === "thought") {
        const a = ensureAssistant(item.id, item.at);
        a.parts.push({ type: "reasoning", text: item.text });
      }
    } else if (it.kind === "tool") {
      const id = it.id.replace(/^t:/, "");
      const tool = transcript.tools[id];
      if (!tool) continue;
      const a = ensureAssistant(it.id, lastAt);
      const raw = tool.rawInput;
      const args = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
      a.parts.push({
        type: "tool-call",
        toolCallId: tool.toolCallId,
        toolName: tool.name || tool.kind || "tool",
        args,
        argsText: JSON.stringify(raw ?? {}),
      });
    } else if (it.kind === "notice") {
      const a = ensureAssistant(it.id, lastAt);
      a.parts.push({ type: "data-notice", data: { text: it.text, tone: it.tone } });
    } else if (it.kind === "plan") {
      const a = ensureAssistant(it.id, lastAt);
      a.parts.push({ type: "data-plan", data: { entries: it.entries } });
    } else if (it.kind === "proof") {
      const a = ensureAssistant(it.id, it.at);
      a.parts.push({ type: "data-proof", data: { gate: it.gate, id: it.id, turnId: it.turnId } });
    } else if (it.kind === "continuation") {
      assistant = null;
      const a = ensureAssistant(it.id, it.at);
      a.parts.push({
        type: "data-continuation",
        data: {
          label: it.label,
          index: it.index,
          max: it.max,
          turnId: it.turnId,
          active: transcript.running && transcript.turnId === it.turnId,
        },
      });
    } else if (it.kind === "repair") {
      assistant = null;
      const a = ensureAssistant(it.id, it.at);
      a.parts.push({
        type: "data-repair",
        data: {
          attempt: it.attempt,
          max: it.max,
          failure: it.failure,
          previousAttempts: it.previousAttempts,
          turnId: it.turnId,
          active: transcript.running && transcript.turnId === it.turnId,
        },
      });
    }
  }
  return out;
}

export { buildMessages };
