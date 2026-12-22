// What the model and effort pickers show, from the connections and the run.
import type { ConfigOption, ConnectionInfo, ModelInfo, SessionRec } from "./types.ts";

export const EFFORT_IDS = ["effort", "reasoning_effort", "thought_level"];
export const effortName = (v: string): string => (v === "xhigh" ? "Extra high" : v.charAt(0).toUpperCase() + v.slice(1));

export function currentModel(connections: ConnectionInfo[], session: SessionRec | null, options: ConfigOption[]) {
  const id = session?.model || options.find((o) => o.id === "model")?.currentValue || "";
  const ordered = [...connections].sort((a, b) => Number(b.id === session?.connection) - Number(a.id === session?.connection));
  for (const connection of ordered) {
    const model: ModelInfo | undefined = connection.models.find((m) => m.id === id);
    if (model) return { id, name: model.name, connection, model };
  }
  const named = options.find((o) => o.id === "model")?.options?.find((o) => o.value === id)?.name;
  return { id, name: named || id, connection: null, model: null };
}

export const currentEffort = (session: SessionRec | null, options: ConfigOption[]): string =>
  session?.effort || options.find((o) => EFFORT_IDS.includes(o.id))?.currentValue || "";

/** Ready connections first, each list narrowed by what he typed. */
export function modelGroups(connections: ConnectionInfo[], query: string): ConnectionInfo[] {
  const q = query.trim().toLowerCase();
  return [...connections]
    .sort((a, b) => Number(b.state === "ready") - Number(a.state === "ready"))
    .map((c) => ({ ...c, models: c.state === "ready" ? c.models.filter((m) => (m.name + " " + c.name).toLowerCase().includes(q)) : [] }))
    .filter((c) => !q || c.models.length || c.name.toLowerCase().includes(q));
}
