// Which models each service offers, and how fx has to be told about them.
// The bundled rows were taken from the public model lists on 2026-12-21.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type ModelInfo = { id: string; name: string; efforts: string[]; context: number | null; pictures: boolean; free: boolean };
/** `responses`: the service lists the model under the Responses API, not Chat Completions. */
export type Model = ModelInfo & { output: number | null; responses: boolean };
type Row = [id: string, name: string, context: number, output: number, pictures: 0 | 1, efforts: string, responses: 0 | 1, free: 0 | 1];
export type Json = Record<string, any>; // answers from other services; every field is checked where it is read

export const KEY_IDS = ['opencode-go', 'openrouter', 'nvidia-nim'] as const;
export type KeyId = (typeof KEY_IDS)[number];

const PREFERRED = ['deepseek-v4-1-flash', 'muse-ember-1-1', 'gpt-6-luna', 'claude-haiku-5-5', 'glm-5-4', 'kimi-k3-1-pro'];
export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export const DAY = 86_400_000;
const OPENROUTER_MAX = 80; // fx refuses a settings file over 64 KiB
const OPENROUTER_FREE_MAX = 25;
const NVIDIA_MAX = 40;
const OUTPUT_CAP = 64_000; // some lists give the whole context as the output limit
const NIM_SKIP = /embed|rerank|safety|guard|translate|detect|cosmos|ocr|parse|parakeet|whisper|riva|flux|sdxl|trellis|gliner|starcoder2|nemoretriever|deplot|paligemma|vila|nvclip|corrdiff|fourcastnet|esm|molmim|diffdock|alphafold|boltz/i;
const GO_BUNDLED: Row[] = [
  ['deepseek-v4.1-flash', 'DeepSeek V4.1 Flash 1214', 1000000, 384000, 1, 'low high max', 0, 0],
  ['deepseek-v4-pro', 'DeepSeek V4 Pro', 1000000, 384000, 0, 'high max', 0, 0],
  ['glm-5.3', 'GLM-5.3', 1000000, 131072, 0, 'low high max', 0, 0],
  ['grok-4.7', 'Grok 4.7', 500000, 500000, 1, 'low medium high xhigh', 1, 0],
  ['glm-5.3-flash', 'GLM-5.3-Flash', 1000000, 131072, 1, 'low high max', 0, 0],
  ['gpt-5.6-luna', 'GPT-5.6 Luna', 1050000, 128000, 1, 'none low medium high xhigh max', 1, 0],
  ['gpt-6-luna', 'GPT-6 Luna', 1050000, 128000, 1, 'none low medium high xhigh max', 1, 0],
  ['claude-haiku-5-5', 'Claude Haiku 5.5', 1000000, 128000, 1, 'low medium high xhigh max', 0, 0],
  ['kimi-k3', 'Kimi K3', 1048576, 1048576, 1, 'max', 0, 0],
  ['mimo-v2.6-flash', 'MiMo-V2.6-Flash', 1048576, 131072, 1, '', 0, 0],
  ['mimo-v2.6-pro', 'MiMo-V2.6-Pro', 1048576, 131072, 1, '', 0, 0],
  ['minimax-m3', 'MiniMax-M3', 1000000, 131072, 1, '', 0, 0],
  ['minimax-m3.1-flash', 'MiniMax M3.1 Flash', 1000000, 524288, 1, 'low medium high xhigh max', 0, 0],
  ['qwen3.8-max', 'Qwen3.8 Max', 1000000, 131072, 1, 'low medium xhigh', 0, 0],
  ['qwen3.8-flash', 'Qwen3.8 Flash', 1000000, 131072, 1, 'low medium xhigh', 0, 0],
  ['qwen3.7-plus', 'Qwen3.7 Plus', 1000000, 65536, 1, '', 0, 0],
  ['kimi-k3.1-pro', 'Kimi K3.1 Pro', 1048576, 1048576, 1, 'low high max', 0, 0],
  ['gemini-4-argon', 'Gemini 4 Argon', 1048576, 65536, 1, 'low medium high', 0, 0],
  ['hy4', 'Hy4', 1048576, 65536, 1, 'none high', 0, 0],
  ['qwen4-max', 'Qwen4 Max', 1000000, 262144, 1, 'low high xhigh', 0, 0],
  ['longcat-2.5', 'LongCat-2.5', 1000000, 262144, 1, '', 0, 0],
  ['step-5', 'Step 5', 1000000, 65536, 1, 'low medium high xhigh max', 0, 0],
  ['hy4-flash', 'Hy4 flash', 1048576, 65536, 1, 'none high', 0, 0],
  ['glm-5.4', 'GLM-5.4', 1000000, 131072, 1, 'low high max', 0, 0],
  ['minimax-m4', 'MiniMax M4', 1000000, 262144, 1, 'low medium high xhigh max', 0, 0],
  ['muse-ember-1.1', 'Muse Ember 1.1', 1048576, 270000, 1, 'minimal low medium high xhigh max', 1, 0],
  ['deepseek-v4.1-flash-fast', 'DeepSeek V4.1 Flash 1214 Fast', 1000000, 384000, 1, 'low high max', 0, 0],
  ['glm-5.3-fast', 'GLM-5.3 Fast', 1000000, 131072, 0, 'low high max', 0, 0],
  ['kimi-k3.1-pro-fast', 'Kimi K3.1 Pro Fast', 1048576, 1048576, 1, 'low high max', 0, 0],
];
const OPENROUTER_BUNDLED: Row[] = [
  ['z-ai/glm-5.3:free', 'Z.ai: GLM 5.3 (free)', 1000000, 131072, 0, 'low high max', 0, 1],
  ['recursive/flint-v1.1:free', 'Recursive: Flint v1.1 (free)', 262144, 65536, 0, '', 0, 1],
  ['nvidia/nemotron-3-ultra-550b-a55b:free', 'NVIDIA: Nemotron 3 Ultra 550B (free)', 1048576, 65536, 0, '', 0, 1],
  ['nvidia/nemotron-3.5-super-vl:free', 'NVIDIA: Nemotron 3.5 Super VL (free)', 262144, 65536, 1, '', 0, 1],
  ['nvidia/nemotron-3.5-lightning:free', 'NVIDIA: Nemotron 3.5 Lightning (free)', 262144, 65536, 0, '', 0, 1],
  ['google/gemma-4-31b-it:free', 'Google: Gemma 4 31B IT (free)', 262144, 32768, 1, '', 0, 1],
  ['deepseek/deepseek-v4.1-flash', 'DeepSeek: DeepSeek V4.1 Flash', 1048576, 943718, 1, 'max high low none', 0, 0],
  ['meta/muse-ember-1.1', 'Meta: Muse Ember 1.1', 1048576, 943718, 1, 'max xhigh high medium low minimal', 0, 0],
  ['openai/gpt-6-luna', 'OpenAI: GPT-6 Luna', 1050000, 128000, 1, 'max xhigh high medium low none', 0, 0],
  ['anthropic/claude-haiku-5.5', 'Anthropic: Claude Haiku 5.5', 1000000, 128000, 1, 'max xhigh high medium low none', 0, 0],
  ['z-ai/glm-5.4', 'Z.ai: GLM 5.4', 1048576, 943718, 1, 'max high low', 0, 0],
  ['moonshotai/kimi-k3.1-pro', 'MoonshotAI: Kimi K3.1 Pro', 1048576, 943718, 1, 'max high low none', 0, 0],
];
const NVIDIA_BUNDLED: Row[] = [
  ['minimaxai/minimax-m3.1-flash', 'MiniMax M3.1 Flash', 1000000, 131072, 1, '', 0, 1],
  ['moonshotai/kimi-k3.1-pro', 'Kimi K3.1 Pro', 1048576, 131072, 1, '', 0, 1],
  ['qwen/qwen4-35b-a3b', 'Qwen4 35B A3B', 262144, 65536, 0, '', 0, 1],
  ['z-ai/glm-5.3-flash', 'GLM 5.3 Flash', 1000000, 131072, 1, '', 0, 1],
  ['nvidia/nemotron-3-ultra-550b-a55b', 'Nemotron 3 Ultra 550B', 1048576, 65536, 0, '', 0, 1],
  ['nvidia/nemotron-3.5-super-vl-120b-a12b', 'Nemotron 3.5 Super VL 120B', 262144, 65536, 1, '', 0, 1],
  ['nvidia/nemotron-3.5-lightning-30b-a3b', 'Nemotron 3.5 Lightning 30B', 262144, 65536, 0, '', 0, 1],
];
const GOOGLE_BUNDLED: Row[] = [
  ['gemini-4-neon', 'Gemini 4 Neon', 1048576, 65536, 1, 'low medium high xhigh', 0, 0],
  ['gemini-4-hydrogen', 'Gemini 4 Hydrogen', 1048576, 65536, 1, 'low medium high xhigh', 0, 0],
  ['gemini-4-carbon', 'Gemini 4 Carbon', 1048576, 65536, 1, 'low medium high', 0, 0],
  ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite', 1048576, 65536, 1, 'minimal low medium high', 0, 0],
];
const CODEX_BUNDLED: Row[] = [
  ['gpt-6.1-terra', 'GPT-6.1 Terra', 1050000, 128000, 1, 'low medium high xhigh', 1, 0],
  ['gpt-6-luna', 'GPT-6 Luna', 1050000, 128000, 1, 'low medium high xhigh', 1, 0],
  ['gpt-5.6-luna', 'GPT-5.6 Luna', 1050000, 128000, 1, 'low medium high xhigh', 1, 0],
];
const OPENCODE_BUNDLED: Row[] = [
  ['google-ai-plan/gemini-4-neon', 'gemini-4-neon (google-ai-plan)', 1048576, 65536, 1, 'low medium high xhigh', 0, 0],
  ['opencode/deepseek-v4.1-flash-free', 'deepseek-v4.1-flash-free (opencode)', 1000000, 131072, 1, 'low high max', 0, 1],
  ['opencode/hy4-flash-free', 'hy4-flash-free (opencode)', 1048576, 65536, 1, 'none high', 0, 1],
  ['opencode/flint-v1.1-free', 'flint-v1.1-free (opencode)', 262144, 65536, 0, '', 0, 1],
];

const PAID_CONNECTIONS = new Set(['claude', 'chatgpt', 'codex', 'google', 'gemini']);

/** True only for a model that costs nothing to use on its service. Paid and metered models are never free. */
export const isFreeModel = (connection: string, model: Pick<ModelInfo, 'id' | 'free'>): boolean => {
  if (PAID_CONNECTIONS.has(connection)) return false;
  if (connection === 'opencode') {
    const slash = model.id.indexOf('/');
    const prov = slash > 0 ? model.id.slice(0, slash) : '';
    const rest = slash > 0 ? model.id.slice(slash + 1) : model.id;
    if (prov === 'opencode') return /(-|:)free$/.test(rest);
    if (prov === 'openrouter') return rest.endsWith(':free');
    if (prov === 'nvidia' || prov.endsWith('-local')) return true;
    if (prov) return false;
    return model.free === true || /(-|:)free$/.test(model.id);
  }
  if (model.free === true) return true;
  if (connection === 'openrouter') return model.id.endsWith(':free');
  if (connection === 'opencode-go') return /(-|:)free$/.test(model.id);
  return false;
};

export const efforts = (list: unknown): string[] => (Array.isArray(list) ? EFFORTS.filter((level) => list.includes(level)) : []);
const fromRow = ([id, name, context, output, pictures, levels, responses, free]: Row): Model =>
  ({ id, name, context, output, pictures: pictures === 1, efforts: efforts(levels.split(' ')), responses: responses === 1, free: free === 1 });
const rank = (id: string): number => {
  const at = PREFERRED.indexOf(id.split('/').pop()!.replaceAll('.', '-'));
  return at < 0 ? PREFERRED.length : at;
};
export const preferredFirst = <T extends { id: string }>(list: T[]): T[] => [...list].sort((a, b) => rank(a.id) - rank(b.id));
/** The fx connection for a model: one name on screen, one connection per API underneath. */
export const wireFor = (connection: string, model: Model | undefined): string =>
  model?.responses ? `${connection}-responses` : connection;

export function goModels(data: Json[]): Model[] {
  return preferredFirst(data.filter((m) => m.type === 'chat' && m.capabilities?.tools?.supported && m.status !== 'deprecated'
    && m.modalities?.output?.includes('text') && m.go?.training === false,
  ).map((m) => ({
    id: String(m.id), name: String(m.name ?? m.id), context: m.limit?.context ?? null, output: m.limit?.output ?? null,
    pictures: Boolean(m.modalities.input?.some((kind: string) => kind.startsWith('image'))),
    efforts: efforts(m.capabilities.reasoning?.effort),
    responses: m.recommended_api === 'responses', free: m.cost?.text?.input?.price === 0 && m.cost.text.output?.price === 0,
  })));
}

export function openRouterModels(data: Json[]): Model[] {
  const usable = data.filter((m) => typeof m?.id === 'string' && m.supported_parameters?.includes('tools')
    && (!/[:~]/.test(m.id) || (m.id.endsWith(':free') && !m.id.includes('~')))
    && m.architecture?.output_modalities?.join() === 'text');
  usable.sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
  const mapped: Model[] = usable.map((m) => ({
    id: String(m.id), name: String(m.name ?? m.id), context: m.context_length ?? null,
    output: m.top_provider?.max_completion_tokens ?? null,
    pictures: Boolean(m.architecture.input_modalities?.includes('image')), efforts: efforts(m.reasoning?.supported_efforts),
    responses: false, free: (Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0) || String(m.id).endsWith(':free'),
  }));
  const free = preferredFirst(mapped.filter((m) => m.free)).slice(0, OPENROUTER_FREE_MAX);
  const paid = preferredFirst(mapped.filter((m) => !m.free));
  return [...free, ...paid.slice(0, OPENROUTER_MAX - free.length)];
}

export function nvidiaModels(data: Json[]): Model[] {
  const usable = data.filter((m) => typeof m?.id === 'string' && !NIM_SKIP.test(m.id));
  return preferredFirst(usable.map((m) => {
    const id = String(m.id);
    return {
      id, name: String(m.name ?? id), context: m.context_length ?? null, output: null,
      pictures: /vl|vision|multimodal/i.test(id), efforts: [], responses: false, free: true,
    };
  })).slice(0, NVIDIA_MAX);
}

export function metadata(model: Model, responses: boolean, openRouter: boolean): Json {
  const context = model.context ?? undefined;
  const levels = model.efforts.map((level) =>
    [level, responses || openRouter ? { reasoning: { effort: level } } : { reasoning_effort: level }]);
  return {
    context_window: context,
    max_output_tokens: Math.min(model.output || 32_000, OUTPUT_CAP, context ? Math.floor(context / 4) : OUTPUT_CAP),
    supports_tool_use: true,
    supports_vision: model.pictures,
    reasoning_efforts: levels.length ? Object.fromEntries(levels) : undefined,
  };
}

export const bundled = (service: string): Model[] => {
  const rows =
    service === 'opencode-go' ? GO_BUNDLED
    : service === 'nvidia-nim' ? NVIDIA_BUNDLED
    : service === 'google' || service === 'gemini' ? GOOGLE_BUNDLED
    : service === 'codex' ? CODEX_BUNDLED
    : service === 'opencode' ? OPENCODE_BUNDLED
    : service === 'pi' ? []
    : OPENROUTER_BUNDLED;
  return preferredFirst(rows.map(fromRow));
};

/** fx knows what his ChatGPT plan offers; it reads its own sign-in, we do not. */
/** For ChatGPT fx lists only ids: gpt-6-luna is GPT-6 Luna. */
const spoken = (id: string) => id.replace(/^gpt-/, 'GPT-').replace(/-([a-z])/g, (_, first: string) => ' ' + first.toUpperCase());

export async function codexModels(saved?: string): Promise<Model[]> {
  const out = await new Promise<string>((done) => {
    const child = spawn('fx', ['models', '--json'], {
      env: { ...process.env, FX_PROVIDER: 'codex', FX_MODEL: saved ?? 'gpt-6-sol' },
      stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000, killSignal: 'SIGKILL',
    });
    let text = '';
    child.stdout.on('data', (chunk) => { text += chunk; });
    child.on('error', () => done(''));
    child.on('close', () => done(text));
  });
  const listed: Json[] = (JSON.parse(out) as Json).models ?? [];
  return preferredFirst(listed.map((m) => {
    const id = String(m.id);
    const parsedEfforts = efforts(m.efforts ?? m.reasoning_efforts);
    const defaultEfforts = /^gpt-(?:6|5\.6)/i.test(id) ? ['low', 'medium', 'high', 'xhigh'] : [];
    const context = typeof m.context_window === 'number'
      ? m.context_window
      : /^gpt-(?:6|5\.6)/i.test(id) ? 1_050_000 : null;
    return {
      id,
      name: String(m.name ?? spoken(id)),
      efforts: parsedEfforts.length ? parsedEfforts : defaultEfforts,
      context,
      output: typeof m.max_output_tokens === 'number' ? m.max_output_tokens : null,
      pictures: true,
      responses: false,
      free: false,
    };
  }));
}

/** Only these three preferences are taken from his fx settings; nothing else of that file goes in the box. */
export async function ownSettings(): Promise<{ model?: string; effort?: string; fast?: boolean }> {
  try {
    const own = JSON.parse(await readFile(join(homedir(), '.fx', 'settings.json'), 'utf8')) as Json;
    const model = own.models?.codex;
    return {
      model: typeof model === 'string' && /^[\w.-]{1,100}$/.test(model) ? model : undefined,
      effort: EFFORTS.includes(own.effort) ? own.effort : undefined,
      fast: typeof own.fast_mode === 'boolean' ? own.fast_mode : undefined,
    };
  } catch {
    return {};
  }
}
