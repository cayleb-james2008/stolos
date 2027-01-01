// Which model a helper gets. His rule, by job: a small one to look things up, the middle one to build, the chat's own
// to review. Always a model of the chat's own connection and never a dearer one than the chat's; where nothing smaller
// is known, none is named and the helper takes the chat's.
import type { Connections } from "../connections.ts";
import { isFreeModel, type Model } from "../model-catalog.ts";
import type { EngineKind, SessionRec } from "../types.ts";

type Sizes = { small: string[]; middle: string[]; large: string[] | "*" };

/** Best first within a size. `"*"`: every other model of that plan is larger. */
export const SIZES: Record<string, Sizes> = {
  chatgpt: { small: ["gpt-6-luna", "gpt-5.6-luna"], middle: [], large: "*" },
  google: { small: ["gemini-3.5-flash-lite"], middle: ["gemini-4-carbon"], large: ["gemini-4-neon", "gemini-4-hydrogen"] },
  "opencode-go": {
    small: ["deepseek-v4.1-flash", "gpt-6-luna"],
    middle: ["glm-5.3", "muse-ember-1.1"],
    large: ["glm-5.4", "kimi-k3.1-pro", "qwen4-max", "qwen3.8-max", "deepseek-v4-pro", "grok-4.7", "gemini-4-argon"],
  },
  openrouter: {
    small: ["deepseek/deepseek-v4.1-flash", "openai/gpt-6-luna", "anthropic/claude-haiku-5.5", "nvidia/nemotron-3.5-lightning:free"],
    middle: ["meta/muse-ember-1.1"],
    large: ["z-ai/glm-5.4", "moonshotai/kimi-k3.1-pro", "nvidia/nemotron-3-ultra-550b-a55b:free"],
  },
  "nvidia-nim": {
    small: ["nvidia/nemotron-3.5-lightning-30b-a3b", "z-ai/glm-5.3-flash"],
    middle: ["nvidia/nemotron-3.5-super-vl-120b-a12b"],
    large: ["nvidia/nemotron-3-ultra-550b-a55b", "moonshotai/kimi-k3.1-pro"],
  },
};

/** 2 large, 1 middle, 0 small or not sized: then nothing is known to be smaller. */
export function sizeOf(connection: string, model: string): 0 | 1 | 2 {
  const sizes = SIZES[connection];
  if (!sizes || sizes.small.includes(model)) return 0;
  if (sizes.middle.includes(model)) return 1;
  return sizes.large === "*" || sizes.large.includes(model) ? 2 : 0;
}

/** What an fx run's helpers are given, from the models that are connected. */
export function helperModels(connection: string, chat: string, connected: Model[]): { scout?: string; builder?: string } {
  const own = connected.find((m) => m.id === chat);
  const size = sizeOf(connection, chat);
  if (!own || !size) return {};
  const free = isFreeModel(connection, own);
  // fx keeps a helper at the chat's address at the service, so it has to be a model that answers there.
  const pick = (ids: string[]) => ids.find((id) => connected.some((m) => m.id === id && m.responses === own.responses && (!free || isFreeModel(connection, m))));
  const scout = pick(SIZES[connection]!.small);
  const builder = size > 1 ? pick(SIZES[connection]!.middle) : undefined;
  return { ...(scout ? { scout } : {}), ...(builder ? { builder } : {}) };
}

/** Claude Code knows its sizes by name. A chat on the small one builds on it too. */
export const claudeBuilder = (chat: string): "sonnet" | "inherit" => (/haiku/i.test(chat) ? "inherit" : "sonnet");

/** What the helpers' models depend on. An engine reads them when it starts, so a change here starts it again. */
export function helperKey(engine: EngineKind, { connection, model }: SessionRec, connections: Connections | null): string {
  if (engine === "claude") return claudeBuilder(model ?? "");
  if (engine !== "fx" || !connection || !model || !connections) return "";
  return connections.fxModel(connection, model).provider + sizeOf(connection, model);
}
