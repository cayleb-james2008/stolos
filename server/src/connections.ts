// The model services Stolos can use and the settings fx gets for them. Keys stay in this process:
// the box only ever sees the address of our own proxy and its run token.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ClaudeAccount } from './claude/account.ts';
import { KEY_SHAPE, KeyStore } from './key-store.ts';
import { DAY, KEY_IDS, bundled, codexModels, goModels, metadata, nvidiaModels, openRouterModels, ownSettings, wireFor } from './model-catalog.ts';
import type { Json, KeyId, Model, ModelInfo } from './model-catalog.ts';
import { allowedPath, bearerIs, forward, refuse } from './model-proxy.ts';
import type { Series } from './model-proxy.ts';

export { KEY_IDS };
export type { KeyId, ModelInfo };

/** The services Stolos keeps a list of models for; Claude Code brings its own. */
type Listed = 'chatgpt' | KeyId;
type Id = 'claude' | Listed;
const IDS: Id[] = ['claude', 'chatgpt', ...KEY_IDS];
type Usage = { label: string; percent: number; resetsAt: string };
export type ConnectionInfo = { id: Id; name: string; state: 'ready' | 'needs-key' | 'signed-out' | 'error'; note?: string; models: ModelInfo[]; usage?: Usage[] };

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
  /** His Claude plan, through his own Claude Code. */
  readonly claude: ClaudeAccount;
  #catalogs = new Map<Listed, { at: number; models: Model[] }>();
  #refreshing = new Map<Listed, Promise<void>>();
  #usage = new Map<KeyId, { at: number; usage?: Usage[]; problem?: string }>();

  #limited = new Map<string, Series>();

  constructor(opts: { dataDir: string; version: string; fetch?: typeof fetch; keyStore?: string; env?: Record<string, string | undefined> }) {
    this.#dataDir = opts.dataDir;
    this.#keys = new KeyStore(opts.dataDir, opts.keyStore || opts.dataDir, opts.env);
    this.claude = new ClaudeAccount(opts.dataDir);
    this.#version = opts.version;
    this.#fetch = opts.fetch ?? fetch;
  }

  list(): Promise<ConnectionInfo[]> {
    return Promise.all(IDS.map((id) => this.#info(id)));
  }

  async saveKey(id: string, key: string): Promise<ConnectionInfo> {
    if (id === 'chatgpt' || id === 'claude') return { ...(await this.#info(id)), note: 'This uses your sign-in, not a key.' };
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
    if (id === 'chatgpt' || id === 'claude') return;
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
    const json = {
      provider: signedIn || !custom.length ? 'codex' : custom[0],
      providers, models, effort: own.effort, fast_mode: own.fast,
    };
    return { json: JSON.parse(JSON.stringify(json)), env: custom.length ? [RUN_TOKEN] : [] };
  }

  fxModel(connection: string, model: string): { provider: string; model: string } {
    if (connection === 'chatgpt') return { provider: 'codex', model };
    if (connection === 'claude') return { provider: 'claude', model };
    const service = this.#keyed(connection);
    const list = this.#load(service)?.models;
    return { provider: wireFor(service, (list?.length ? list : bundled(service)).find((m) => m.id === model)), model };
  }

  /** The caller has already matched the run token to `runId`; pass `token` to have it checked here too. `tell` hears of trouble that lasts. */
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
    const full = (this.#usage.get(service)?.usage ?? []).filter((meter) => meter.percent >= 100)
      .map((meter) => Date.parse(meter.resetsAt)).filter((reset) => reset > Date.now());
    const limit = { service: SERVICES[service].name, runId: at.runId, since: this.#limited, meterReset: full.length ? Math.max(...full) : null, tell: at.tell };
    await forward(req, res, path, { base: SERVICES[service].base, key, headers, fetch: this.#fetch, limit });
  }

  #keyed(id: string): KeyId {
    if (!Object.hasOwn(SERVICES, id)) throw new Error('Unknown connection.');
    return id as KeyId;
  }

  async #info(id: Id): Promise<ConnectionInfo> {
    const models = (list: Model[]) => list.map(({ output: _, responses: __, ...shown }) => shown);
    if (id === 'claude') {
      const plan = await this.claude.plan();
      return { id, name: 'Claude', ...plan, models: models(plan.models) };
    }
    if (id === 'chatgpt') {
      const signedIn = this.#signedIn();
      return { id, name: 'ChatGPT', state: signedIn ? 'ready' : 'signed-out',
        note: signedIn ? undefined : 'Sign in to ChatGPT in fx.', models: models(await this.#catalog(id)) };
    }
    const info = { id, name: SERVICES[id].name, models: models(await this.#catalog(id)) };
    const key = await this.#keys.get(id);
    if (!key) return { ...info, state: 'needs-key' };
    if (id !== 'opencode-go') return { ...info, state: 'ready' };
    const { usage, problem } = await this.#meters(key);
    if (problem) return { ...info, state: 'error', note: problem };
    const spent = usage?.find((meter) => meter.percent >= 100);
    return { ...info, state: 'ready', usage, note: spent ? `The limit for ${spent.label.toLowerCase()} is used up.` : undefined };
  }

  // "v2": the list's shape changed; an older file is not read.
  #listFile(id: Listed): string {
    return join(this.#dataDir, `models-v2-${id}.json`);
  }

  /** The last list from the service, from memory or from disk. */
  #load(id: Listed): { at: number; models: Model[] } | undefined {
    let cached = this.#catalogs.get(id);
    if (!cached) {
      try { cached = JSON.parse(readFileSync(this.#listFile(id), 'utf8')); } catch { /* none yet */ }
      if (cached) this.#catalogs.set(id, cached);
    }
    return cached;
  }

  /** Never waits for the network: the saved or bundled list now, a newer one next time. */
  async #catalog(id: Listed): Promise<Model[]> {
    const cached = this.#load(id);
    const stale = !cached || Date.now() - cached.at > DAY;
    if (id === 'chatgpt') {
      if (stale && this.#signedIn()) void this.#refresh(id);
      const saved = (await ownSettings()).model;
      const listed = cached?.models ?? [];
      if (!saved) return listed;
      const chosen = listed.find((m) => m.id === saved) ?? { id: saved, name: saved, efforts: [], context: null, output: null, pictures: true, responses: false, free: false };
      return [chosen, ...listed.filter((m) => m.id !== saved)];
    }
    if (stale && (await this.#keys.get(id))) void this.#refresh(id);
    return cached?.models.length ? cached.models : bundled(id);
  }

  #refresh(id: Listed): Promise<void> {
    let running = this.#refreshing.get(id);
    if (running) return running;
    running = (async () => {
      let models: Model[] = [];
      try {
        if (id === 'chatgpt') models = await codexModels((await ownSettings()).model);
        else {
          const headers: Record<string, string> = { 'user-agent': `stolos/${this.#version}` };
          if (id === 'nvidia-nim') {
            const key = await this.#keys.get(id);
            if (key) headers.authorization = `Bearer ${key}`;
          }
          const answer = await this.#fetch(SERVICES[id].list, { headers, signal: AbortSignal.timeout(8000) });
          if (answer.ok) {
            const parse = id === 'opencode-go' ? goModels : id === 'nvidia-nim' ? nvidiaModels : openRouterModels;
            models = parse(((await answer.json()) as Json).data ?? []);
          }
        }
        if (models.length) {
          await mkdir(this.#dataDir, { recursive: true });
          await writeFile(this.#listFile(id), JSON.stringify({ at: Date.now(), models }));
        }
      } catch { /* keep what we had */ }
      // After a failure, keep the old list and try again in an hour.
      const old = this.#catalogs.get(id);
      this.#catalogs.set(id, models.length ? { at: Date.now(), models } : { at: Date.now() - DAY + 3_600_000, models: old?.models ?? [] });
    })().finally(() => this.#refreshing.delete(id));
    this.#refreshing.set(id, running);
    return running;
  }

  #signedIn(): boolean {
    return existsSync(join(homedir(), '.fx', 'chatgpt-auth.json'));
  }

  async #check(service: KeyId, key: string): Promise<string | null> {
    const { name, check } = SERVICES[service];
    try {
      const nim = service === 'nvidia-nim';
      const headers: Record<string, string> = { authorization: `Bearer ${key}`, 'user-agent': `stolos/${this.#version}` };
      if (nim) headers['content-type'] = 'application/json';
      const answer = await this.#fetch(check, {
        method: nim ? 'POST' : 'GET',
        headers,
        body: nim ? JSON.stringify({ model: 'google/gemma-3-4b-it', messages: [{ role: 'user', content: 'hi' }], max_tokens: 1 }) : undefined,
        redirect: 'error', signal: AbortSignal.timeout(10_000),
      });
      await answer.body?.cancel();
      if (answer.ok || (nim && [400, 404, 429].includes(answer.status))) return null;
      if (answer.status === 401 || (nim && answer.status === 403)) return `${name} did not accept that key.`;
      if (answer.status === 403 && service === 'opencode-go') return 'That key has no active OpenCode Go plan.';
      return `${name} answered with error ${answer.status}. Nothing was saved.`;
    } catch {
      return `Could not reach ${name}. Nothing was saved.`;
    }
  }

  async #meters(key: string): Promise<{ usage?: Usage[]; problem?: string }> {
    const cached = this.#usage.get('opencode-go');
    if (cached && Date.now() - cached.at < 60_000) return cached;
    const fresh: { at: number; usage?: Usage[]; problem?: string } = { at: Date.now(), usage: cached?.usage };
    try {
      const answer = await this.#fetch(SERVICES['opencode-go'].check, {
        headers: { authorization: `Bearer ${key}`, 'user-agent': `stolos/${this.#version}` },
        redirect: 'error', signal: AbortSignal.timeout(2000),
      });
      if (answer.status === 401) fresh.problem = 'OpenCode no longer accepts this key.';
      else if (answer.status === 403) fresh.problem = 'This key has no active OpenCode Go plan.';
      else if (answer.ok) {
        const { usage } = (await answer.json()) as Json;
        fresh.usage = ([['rolling', '5 hours'], ['weekly', 'This week'], ['monthly', 'This month']] as const)
          .filter(([name]) => typeof usage?.[name]?.percent === 'number')
          .map(([name, label]) => ({ label, percent: usage[name].percent, resetsAt: String(usage[name].resetsAt) }));
      }
    } catch { /* usage is extra; the connection stays ready */ }
    this.#usage.set('opencode-go', fresh);
    return fresh;
  }
}
