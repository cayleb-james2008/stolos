import type { SessionRec } from "@/lib/types";
import type { Transcript as TranscriptState } from "@/lib/reduce";

export function modelLabelFor(configOptions: TranscriptState["configOptions"], session: SessionRec | null): string {
  const m = configOptions.find((o) => o.id === "model")?.currentValue || session?.model || "";
  const p = configOptions.find((o) => o.id === "provider")?.currentValue || session?.provider || "";
  if (!m) return "";
  return (p ? p + " / " : "") + m;
}

export function composerCommandsFor(commands: TranscriptState["commands"]): Array<{ name: string; description?: string }> {
  const map = new Map<string, { name: string; description?: string }>();
  map.set("compact", { name: "compact", description: "Compact the run context" });
  map.set("rename", { name: "rename", description: "Rename this run" });
  for (const c of commands) {
    if (!c || typeof c.name !== "string" || !c.name.trim()) continue;
    const prev = map.get(c.name);
    map.set(c.name, { name: c.name, description: c.description || prev?.description });
  }
  return [...map.values()];
}
