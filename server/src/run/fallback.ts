// Another model to go on with when the current one's plan is used up.
import type { Store } from "../store.ts";
import type { SessionRec } from "../types.ts";
import type { Connections, ModelInfo } from "../connections.ts";
import type { Shared } from "./shared.ts";
import { serviceOf } from "./launch.ts";

export type Candidate = { connection: string; model: string; name: string };

/** OpenRouter charges per use unless the model is marked free. */
const costsMoney = (connection: string, model: ModelInfo) => connection === "openrouter" && !model.free;
const key = (connection: string, model: string) => connection + "/" + model;

/** First the model he used last in another run on another service, then a free model of a connected service. */
export async function fallbackCandidates(store: Store, connections: Connections | null, current: string | undefined, tried: Set<string>): Promise<Candidate[]> {
  if (!connections) return [];
  const list = await connections.list();
  const out: Candidate[] = [];
  const seen = new Set(tried);
  const add = (connection: string, model: ModelInfo) => {
    if (costsMoney(connection, model)) return;
    const id = key(connection, model.id);
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ connection, model: model.id, name: model.name || model.id });
  };
  const used = store.state.sessions
    .filter((s) => !s.hidden && !s.practice && s.connection && s.model && s.connection !== current)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  for (const s of used) {
    const info = list.find((c) => c.id === s.connection && c.state === "ready");
    const model = info?.models.find((m) => m.id === s.model);
    if (info && model) add(info.id, model);
  }
  for (const info of list) {
    if (info.state !== "ready") continue;
    for (const model of info.models) if (model.free) add(info.id, model);
  }
  return out;
}

/** Whether the agent already did something in this turn: a tool call is work; a refusal at the start is not. */
export function workedThisTurn(log: { type: string }[]): boolean {
  return log.slice(log.findLastIndex((e) => e.type === "turn.started") + 1).some((e) => e.type === "tool.call");
}

/** Switches to the next model not tried in this turn and says which one in one line. */
export async function switchFallback(opts: {
  shared: Shared;
  rec: SessionRec;
  tried: Set<string>;
  line: string;
  use: (choice: { connection: string; model: string }) => Promise<void>;
  emit: (text: string) => void;
}): Promise<boolean> {
  const { shared, rec, tried, line, use, emit } = opts;
  const current = serviceOf(rec);
  if (rec.connection && rec.model) tried.add(key(rec.connection, rec.model));
  const candidates = await fallbackCandidates(shared.store, shared.connections, current, tried);
  if (!candidates.length) return false;
  const from = (shared.connections ? await shared.connections.list() : []).find((c) => c.id === current)?.name
    ?? (line.includes(":") ? line.slice(0, line.indexOf(":")).trim() : "The model");
  for (const c of candidates) {
    tried.add(key(c.connection, c.model));
    try {
      await use({ connection: c.connection, model: c.model });
    } catch {
      continue;
    }
    const reset = /\bresets at ([^.\n]+)/i.exec(line)?.[1]?.trim();
    emit(from + " is used up" + (reset ? " until " + reset : "") + ". Going on with " + c.name + ".");
    return true;
  }
  return false;
}
