import type { Transcript } from "./reduce";
import { toolOutputText, toolSubtitle } from "./tools";

export type TranscriptMatch = { id: string; kind: string; snippet: string; at: number };

/** Case-insensitive search across the current run's transcript, tools and proofs. */
export function searchTranscript(transcript: Transcript, query: string, limit = 120): TranscriptMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const out: TranscriptMatch[] = [];
  const push = (id: string, kind: string, text: string, at: number) => {
    if (out.length >= limit) return;
    const flat = String(text || "").replace(/\s+/g, " ").trim();
    if (!flat) return;
    const idx = flat.toLowerCase().indexOf(needle);
    if (idx < 0) return;
    const start = Math.max(0, idx - 48);
    const snippet = (start > 0 ? "…" : "") + flat.slice(start, start + 150) + (start + 150 < flat.length ? "…" : "");
    out.push({ id, kind, snippet, at });
  };
  for (const it of transcript.items) {
    if (out.length >= limit) break;
    if (it.kind === "message") {
      const kind = it.role === "user" ? "You" : it.role === "agent" ? "Fleet" : it.role === "thought" ? "Thought" : "Steer";
      push(it.id, kind, it.text, it.at);
      if (it.images?.length) push(it.id + ":img", "Image", it.images.map((img) => img.name || img.mimeType).join(" "), it.at);
    } else if (it.kind === "notice") {
      push(it.id, "Notice", it.text, it.at);
    } else if (it.kind === "plan") {
      push(it.id, "Plan", it.entries.map((e) => e.content || "").join(" · "), it.at);
    } else if (it.kind === "tool") {
      const tool = transcript.tools[it.id.replace(/^t:/, "")];
      if (tool) push(it.id, "Tool", [tool.title, tool.name, toolSubtitle(tool), toolOutputText(tool)].filter(Boolean).join(" "), 0);
    } else if (it.kind === "proof") {
      push(it.id, "Proof", [it.gate.verdict, it.gate.summary, it.gate.receiptText].join(" "), it.at);
    }
  }
  return out;
}
