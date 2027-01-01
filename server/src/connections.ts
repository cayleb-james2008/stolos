// The model services Stolos can use and the settings fx / ACP engines get for them.
// Keys stay in this process: the box only ever sees our proxy address and its run token.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { discoverFxGoogleModels, discoverOpencodeModels, resolveAdapter } from './acp/adapters.ts';
import { buildAcpConnectionInfo, mergeQuotaMeters, probeAcpQuota, type AcpConnId } from './acp/quota.ts';
import { ClaudeAccount, spokenId } from './claude/account.ts';
import { KEY_SHAPE, KeyStore } from './key-store.ts';
import { DAY, KEY_IDS, bundled, codexModels, goModels, metadata, nvidiaModels, openRouterModels, ownSettings, wireFor } from './model-catalog.ts';
import type { Json, KeyId, Model, ModelInfo } from './model-catalog.ts';
import { allowedPath, bearerIs, checkServiceKey, fetchOpenCodeGoMeters, forward, refuse } from './model-proxy.ts';
import type { Series } from './model-proxy.ts';
import type { EngineKind, QuotaMeter } from './types.ts';

export { KEY_IDS };
export { engineForConnection, pickDefaultModel } from './connection-pick.ts';
export type { KeyId, ModelInfo };

type Listed = 'chatgpt' | KeyId | AcpConnId;
export type Id = 'claude' | Listed;
// Keep original 5 IDs first for backward compatibility; append widened ACP providers after.
const IDS: Id[] = ['claude', 'chatgpt', ...KEY_IDS, 'opencode', 'google', 'codex', 'pi', 'gemini'];
const ACP_IDS = new Set<string>(['opencode', 'google', 'codex', 'pi', 'gemini']);
const NON_KEYED = new Set<string>(['claude', 'chatgpt', ...ACP_IDS]);

export type ConnectionInfo = {
  id: Id;
  name: string;
  engine?: EngineKind;
  state: 'ready' | 'needs-key' | 'signed-out' | 'error';
  /** The program it runs on is not on this computer. */
  missing?: boolean;
  note?: string;
  models: ModelInfo[];
  usage?: QuotaMeter[];
  quota?: QuotaMeter[];
};

export const BOX_URL = 'http://127.0.0.1:4199/m';
export const RUN_TOKEN = 'STOLOS_RUN_TOKEN';

const SERVICES = {
  'opencode-go': {
    name: 'OpenCode Go', base: 'https://opencode.ai/inference/go/openai/v1',
    list: 'https://opencode.ai/inference/go/v1/models', check: 'https://opencode.ai/inference/go/v1/usage',
  },
  openrouter: {
    name: 'OpenRouter', base: 'https://openrouter.ai/api/v1',
    list: 'https://openrouter.ai/api/v1/models', check: 'https://openrouter.ai/api/v1/key',
  },
  'nvidia-nim': {
    name: 'NVIDIA NIM', base: 'https://integrate.api.nvidia.com/v1',
    list: 'https://integrate.api.nvidia.com/v1/models', check: 'https://integrate.api.nvidia.com/v1/chat/completions',
  },
};

export class Connections {
  #dataDir: string;
  #keys: KeyStore;
  #version: string;
  #fetch: typeof fetch;
  #env: Record<string, string | undefined>;
  readonly claude: ClaudeAccount;
  /** The models of his running OpenCode, or null while it does not answer. */
  openCode: () => Promise<Model[] | null> = async () => null;
  #catalogs = new Map<Listed, { at: number; models: Model[] }>();
  #refreshing = new Map<Listed, Promise<void>>();
  #usage = new Map<string, { at: number; usage?: QuotaMeter[]; problem?: string }>();
  #limited = new Map<string, Series>();

  constructor(opts: { dataDir: string; version: string; fetch?: typeof fetch; keyStore?: string; env?: Record<string, string | undefined> }) {
    this.#dataDir = opts.dataDir;
    this.#env = opts.env ?? process.env;
    this.#keys = new KeyStore(opts.dataDir, opts.keyStore || opts.dataDir, opts.env);
    this.claude = new ClaudeAccount(opts.dataDir);
    this.#version = opts.version;
    this.#fetch = opts.fetch ?? fetch;
  }

  list(): Promise<ConnectionInfo[]> {
    return Promise.all(IDS.map((id) => this.#info(id)));
  }

  async saveKey(id: string, key: string): Promise<ConnectionInfo> {
    if (NON_KEYED.has(id)) return { ...(await this.#info(id as Id)), note: 'This uses your sign-in, not a key.' };
    const service = this.#keyed(id);
    const trimmed = key.trim();
    const problem = KEY_SHAPE.test(trimmed) ? await this.#check(service, trimmed) : 'That does not look like a key.';
    if (problem) return { ...(await this.#info(service)), state: 'error', note: problem };
    await this.#keys.set(service, SERVICES[service].name, trimmed);
    this.#usage.delete(service);
    await this.#refresh(service);
    return this.#info(service);
  }

  async forget(id: string): Promise<void> {
    if (NON_KEYED.has(id)) return;
    const service = this.#keyed(id);
    await this.#keys.forget(service);
    this.#usage.delete(service);
  }

  async fxSettings(): Promise<{ json: object; env: string[] }> {
    const own = await ownSettings();
    const signedIn = this.#signedIn();
    const chatgpt = own.model ?? (signedIn ? (await this.#catalog('chatgpt'))[0]?.id : undefined);
    const providers: Json = {};
    const models: Record<string, string> = chatgpt ? { codex: chatgpt } : {};
    for (const service of KEY_IDS) {
      if (!(await this.#keys.get(service))) continue;
      for (const model of await this.#catalog(service)) {
        const name = wireFor(service, model);
        const responses = model.responses;
        providers[name] ??= {
          protocol: responses ? 'openai-responses' : 'openai-chat-completions',
          base_url: `${BOX_URL}/${service}/v1`,
          auth: { type: 'bearer', env: RUN_TOKEN },
          model_metadata: {},
        };
        providers[name].model_metadata[model.id] = metadata(model, responses, service === 'openrouter');
        models[name] ??= model.id;
      }
    }
    const custom = Object.keys(providers);
    const json = { provider: signedIn || !custom.length ? 'codex' : custom[0], providers, models, effort: own.effort, fast_mode: own.fast };
    return { json: JSON.parse(JSON.stringify(json)), env: custom.length ? [RUN_TOKEN] : [] };
  }

  /** The models a service is known to offer. */
  catalog(connection: string): Promise<Model[]> {
    return this.#catalog(connection as Listed);
  }

  /** A model by the name the picker shows. */
  nameOf(connection: string, id: string): string {
    const list = connection === 'claude' ? [] : this.#load(connection as Listed)?.models ?? bundled(connection);
    return list.find((m) => m.id === id)?.name ?? spokenId(id) ?? id;
  }

  fxModel(connection: string, model: string): { provider: string; model: string } {
    if (connection === 'chatgpt' || connection === 'codex') return { provider: 'codex', model };
    if (NON_KEYED.has(connection)) return { provider: connection, model };
    const service = this.#keyed(connection);
    const list = this.#load(service)?.models;
    return { provider: wireFor(service, (list?.length ? list : bundled(service)).find((m) => m.id === model)), model };
  }

  async proxy(req: IncomingMessage, res: ServerResponse, at: { connection: string; rest: string; runId: string; token?: string; tell?: (text: string) => void }): Promise<void> {
    if (at.token !== undefined && !bearerIs(req, at.token)) return refuse(res, 401, 'Wrong run token.');
    if (!Object.hasOwn(SERVICES, at.connection)) return refuse(res, 404, 'Not found.');
    const service = at.connection as KeyId;
    const path = allowedPath(req, res, at.rest);
    if (!path) return;
    const key = await this.#keys.get(service);
    if (!key) return refuse(res, 401, `No key for ${SERVICES[service].name}. Add it in Stolos.`);
    const headers: Record<string, string> = { 'user-agent': `stolos/${this.#version}` };
    if (service === 'opencode-go') headers['x-opencode-session'] = at.runId.replace(/[^\x21-\x7e]/g, '-').slice(0, 200);
    const full = (this.#usage.get(service)?.usage ?? []).filter((m) => m.percent >= 100)
      .map((m) => Date.parse(m.resetsAt)).filter((reset) => reset > Date.now());
    const limit = { service: SERVICES[service].name, runId: at.runId, since: this.#limited, meterReset: full.length ? Math.max(...full) : null, tell: at.tell };
    await forward(req, res, path, { base: SERVICES[service].base, key, headers, fetch: this.#fetch, limit });
  }

  #keyed(id: string): KeyId {
    if (!Object.hasOwn(SERVICES, id)) throw new Error('Unknown connection.');
    return id as KeyId;
  }

  async #info(id: Id): Promise<ConnectionInfo> {
    const strip = (list: Model[]) => list.map(({ output: _, responses: __, ...shown }) => shown);
    if (id === 'claude') {
      const plan = await this.claude.plan();
      const quota = mergeQuotaMeters(plan.usage);
      return { id, name: 'Claude', engine: 'claude', ...plan, models: strip(plan.models), ...(quota.length ? { quota } : {}) };
    }
    if (id === 'chatgpt') {
      const signedIn = this.#signedIn(), fx = resolveAdapter('fx', { env: this.#env });
      return {
        id, name: 'ChatGPT', engine: 'fx', state: signedIn ? 'ready' : 'signed-out',
        note: signedIn ? undefined : (fx ? 'Not signed in. To use it here,' : 'It runs through fx, which is not installed here. Once it is,') + ' run fx login codex in a terminal.', models: strip(await this.#catalog(id)),
        ...(signedIn || fx ? {} : { missing: true }),
      };
    }
    const running = id === 'opencode' ? await this.openCode().catch(() => null) : null;
    if (running?.length) {
      this.#catalogs.set('opencode', { at: Date.now(), models: running });
      return { id, name: 'OpenCode', engine: 'opencode', state: 'ready', models: strip(running) };
    }
    if (ACP_IDS.has(id)) {
      return buildAcpConnectionInfo(id as AcpConnId, {
        env: this.#env, signedInFx: this.#signedIn(),
        catalog: (cid) => this.#catalog(cid), codexQuota: (cmd) => this.#codexQuota(cmd),
      });
    }
    const keyId = id as KeyId;
    const info = { id: keyId, name: SERVICES[keyId].name, engine: 'fx' as const, models: strip(await this.#catalog(keyId)) };
    const key = await this.#keys.get(keyId);
    if (!key) return { ...info, state: 'needs-key' };
    if (keyId !== 'opencode-go') return { ...info, state: 'ready' };
    const { usage, problem } = await this.#meters(key);
    if (problem) return { ...info, state: 'error', note: problem };
    const spent = usage?.find((m) => m.percent >= 100);
    return { ...info, state: 'ready', usage, ...(usage?.length ? { quota: usage } : {}), note: spent ? `The limit for ${spent.label.toLowerCase()} is used up.` : undefined };
  }

  async #codexQuota(command: string): Promise<QuotaMeter[]> {
    const cached = this.#usage.get('codex');
    if (cached && Date.now() - cached.at < 300_000) return cached.usage ?? [];
    if (!cached) {
      this.#usage.set('codex', { at: Date.now(), usage: [] });
      void probeAcpQuota({ command, timeoutMs: 5_000 }).then((s) => this.#usage.set('codex', { at: Date.now(), usage: s.quota })).catch(() => {});
    }
    return cached?.usage ?? [];
  }

  #listFile = (id: Listed) => join(this.#dataDir, `models-v2-${id}.json`);

  #load(id: Listed): { at: number; models: Model[] } | undefined {
    let cached = this.#catalogs.get(id);
    if (!cached) {
      try { cached = JSON.parse(readFileSync(this.#listFile(id), 'utf8')); } catch { /* none yet */ }
      if (cached) this.#catalogs.set(id, cached);
    }
    return cached;
  }

  async #catalog(id: Listed): Promise<Model[]> {
    const cached = this.#load(id);
    const stale = !cached || Date.now() - cached.at > DAY;
    if (id === 'chatgpt') {
      if (stale && this.#signedIn()) void this.#refresh(id);
      const saved = (await ownSettings()).model;
      const listed = cached?.models ?? [];
      if (!saved) return listed;
      const chosen = listed.find((m) => m.id === saved) ?? { id: saved, name: saved, efforts: ['low', 'medium', 'high', 'xhigh'], context: 1_050_000, output: null, pictures: true, responses: false, free: false };
      return [chosen, ...listed.filter((m) => m.id !== saved)];
    }
    if (id === 'opencode' || id === 'google') {
      if (stale) void this.#refresh(id);
      return cached?.models.length ? cached.models : bundled(id);
    }
    if (ACP_IDS.has(id)) return bundled(id);
    if (stale && (await this.#keys.get(id as KeyId))) void this.#refresh(id);
    return cached?.models.length ? cached.models : bundled(id);
  }

  #refresh(id: Listed): Promise<void> {
    let running = this.#refreshing.get(id);
    if (running) return running;
    running = (async () => {
      let models: Model[] = [];
      try {
        if (id === 'chatgpt') models = await codexModels((await ownSettings()).model);
        else if (id === 'opencode') {
          const bin = resolveAdapter('opencode', { env: this.#env })?.command;
          if (bin) models = await discoverOpencodeModels(bin, this.#env);
        } else if (id === 'google') {
          const bin = resolveAdapter('fx', { env: this.#env })?.command;
          if (bin) models = await discoverFxGoogleModels(bin, this.#env);
        } else if (!ACP_IDS.has(id)) {
          const keyId = id as KeyId;
          const headers: Record<string, string> = { 'user-agent': `stolos/${this.#version}` };
          if (keyId === 'nvidia-nim') {
            const key = await this.#keys.get(keyId);
            if (key) headers.authorization = `Bearer ${key}`;
          }
          const answer = await this.#fetch(SERVICES[keyId].list, { headers, signal: AbortSignal.timeout(8000) });
          if (answer.ok) {
            const parse = keyId === 'opencode-go' ? goModels : keyId === 'nvidia-nim' ? nvidiaModels : openRouterModels;
            models = parse(((await answer.json()) as Json).data ?? []);
          }
        }
        if (models.length) {
          await mkdir(this.#dataDir, { recursive: true });
          await writeFile(this.#listFile(id), JSON.stringify({ at: Date.now(), models }));
        }
      } catch { /* keep what we had */ }
      const old = this.#catalogs.get(id);
      this.#catalogs.set(id, models.length ? { at: Date.now(), models } : { at: Date.now() - DAY + 3_600_000, models: old?.models ?? [] });
    })().finally(() => this.#refreshing.delete(id));
    this.#refreshing.set(id, running);
    return running;
  }

  #signedIn = () => existsSync(join(homedir(), '.fx', 'chatgpt-auth.json'));

  #check(service: KeyId, key: string): Promise<string | null> {
    const { name, check } = SERVICES[service];
    return checkServiceKey({ id: service, name, checkUrl: check, key, version: this.#version, fetcher: this.#fetch });
  }

  async #meters(key: string): Promise<{ usage?: QuotaMeter[]; problem?: string }> {
    const cached = this.#usage.get('opencode-go');
    if (cached && Date.now() - cached.at < 60_000) return cached;
    const got = await fetchOpenCodeGoMeters({ checkUrl: SERVICES['opencode-go'].check, key, version: this.#version, fetcher: this.#fetch });
    const fresh = { at: Date.now(), usage: got.usage ?? cached?.usage, problem: got.problem };
    this.#usage.set('opencode-go', fresh);
    return fresh;
  }
}
