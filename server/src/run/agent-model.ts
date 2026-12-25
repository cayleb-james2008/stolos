import type { Connections } from "../connections.ts";
import type { ConfigOption, SessionRec } from "../types.ts";
import type { Engine } from "./engine.ts";

export type ModelChoice = { connection: string; model: string; effort?: string };

/** What he chose for this run; null when that was left to fx. */
export function pickedModel(rec: SessionRec): ModelChoice | null {
  const { connection, model, effort } = rec;
  return connection && model ? { connection, model, effort } : null;
}

/** Why this choice cannot be used now, in plain words, or null. */
export async function unusableModel(connections: Connections | null, choice: ModelChoice): Promise<string | null> {
  if (!connections) return "Model connections are not available.";
  const info = (await connections.list()).find((c) => c.id === choice.connection);
  if (!info) return "Unknown model service.";
  if (info.state !== "ready") return info.name + " is not ready" + (info.note ? ": " + info.note : ".");
  return null;
}

/** Re-apply a saved model choice onto a freshly started or resumed fx engine. */
export async function restoreEngineModel(
  engine: Engine,
  connections: Connections | null,
  choice: ModelChoice,
  setOptions: (options: ConfigOption[]) => void,
  warn: (text: string) => void,
): Promise<void> {
  if (!connections) return;
  try {
    const why = await unusableModel(connections, choice);
    if (why) throw new Error(why);
    const target = connections.fxModel(choice.connection, choice.model);
    let options = await engine.setOption("provider", target.provider);
    options = (await engine.setOption("model", target.model)) ?? options;
    if (choice.effort) options = (await engine.setOption("effort", choice.effort)) ?? options;
    if (options) setOptions(options as ConfigOption[]);
  } catch (err) {
    warn("Could not use " + choice.model + ". " + String((err as Error).message || err) + " Pick another model.");
  }
}
