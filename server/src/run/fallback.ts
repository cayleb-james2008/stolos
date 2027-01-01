// Another free model to go on with when the current one is used up, withdrawn, refuses or stops answering.
import type { Store } from "../store.ts";
import type { SessionRec } from "../types.ts";
import type { Connections, ModelInfo } from "../connections.ts";
import { isFreeModel } from "../model-catalog.ts";
import type { Shared } from "./shared.ts";
import { serviceOf } from "./launch.ts";

export type Candidate = { connection: string; model: string; name: string };
export type Switching = "limit" | "refused" | "error";

const key = (connection: string, model: string) => connection + "/" + model;

/** Ready connected services' models that cost nothing, the ones he used last first. Never a paid or metered one. */
export async function freeCandidates(store: Store, connections: Connections | null, current: string | undefined, tried: Set<string>): Promise<Candidate[]> {
  if (!connections) return [];
  const list = await connections.list();
  const out: Candidate[] = [];
  const seen = new Set(tried);
  const add = (connection: string, model: ModelInfo) => {
    if (!isFreeModel(connection, model)) return;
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
    for (const model of info.models) add(info.id, model);
  }
  return out;
}

async function currentIsFree(connections: Connections, rec: SessionRec): Promise<boolean> {
  const connection = serviceOf(rec);
  if (!connection || !rec.model) return false;
  const info = (await connections.list()).find((c) => c.id === connection);
  const model = info?.models.find((m) => m.id === rec.model);
  return isFreeModel(connection, model ?? { id: rec.model, free: false });
}

/** Whether the agent already did something in this turn: a tool call is work; a refusal at the start is not. */
export function workedThisTurn(log: { type: string }[]): boolean {
  return log.slice(log.findLastIndex((e) => e.type === "turn.started") + 1).some((e) => e.type === "tool.call");
}

/** Switches to the next free model not tried in this turn and says which one in one line. */
export async function switchFallback(opts: {
  shared: Shared;
  rec: SessionRec;
  tried: Set<string>;
  line: string;
  kind?: Switching;
  use: (choice: { connection: string; model: string }) => Promise<void>;
  emit: (text: string) => void;
}): Promise<boolean> {
  const { shared, rec, tried, line, use, emit } = opts;
  const kind = opts.kind ?? "limit";
  const current = serviceOf(rec);
  if (rec.connection && rec.model) tried.add(key(rec.connection, rec.model));
  const connections = shared.connections;
  if (!connections) return false;
  // A paid model only switches when its plan is used up, and then still only to a free model.
  if (kind !== "limit" && !(await currentIsFree(connections, rec))) return false;
  const candidates = await freeCandidates(shared.store, connections, current, tried);
  const info = (await connections.list()).find((c) => c.id === current);
  const serviceName = info?.name ?? (line.includes(":") ? line.slice(0, line.indexOf(":")).trim() : "The model");
  const modelName = info?.models.find((m) => m.id === rec.model)?.name ?? rec.model ?? serviceName;
  const reset = /\bresets at ([^.\n]+)/i.exec(line)?.[1]?.trim();
  const why = kind === "limit" ? serviceName + " is used up" + (reset ? " until " + reset : "")
    : kind === "error" ? modelName + " stopped answering"
    : /deprecat|withdraw|no longer (?:available|supported|exists)|not found|unknown model|does not exist/i.test(line) ? modelName + " was withdrawn"
    : serviceName + " refused the request";
  if (!candidates.length) {
    emit(why + ". No other free model is connected, so the run stopped.");
    return false;
  }
  for (const c of candidates) {
    tried.add(key(c.connection, c.model));
    try {
      await use({ connection: c.connection, model: c.model });
    } catch {
      continue;
    }
    emit(why + ". Going on with " + c.name + ".");
    return true;
  }
  emit(why + ". No other free model could be used, so the run stopped.");
  return false;
}

/** A free model on a keyed service, from which a run may move to another free one. */
export function freeElsewhere(rec: SessionRec): boolean {
  const connection = serviceOf(rec);
  return Boolean(rec.model && (connection === "opencode-go" ? /(-|:)free$/.test(rec.model) : connection === "openrouter" && rec.model.endsWith(":free")));
}
