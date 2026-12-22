// The model services Stolos can use and the settings fx gets for them. Keys stay in this process:
// the box only ever sees the address of our own proxy and its run token.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DAY, EFFORTS, bundled, codexModels, goModels, ownSettings, metadata, openRouterModels, preferredFirst, wireFor } from './model-catalog.ts';
import type { Json, Model, ModelInfo } from './model-catalog.ts';
import { allowedPath, bearerIs, forward, refuse } from './model-proxy.ts';
import type { Series } from './model-proxy.ts';

export type { ModelInfo } from './model-catalog.ts';

type Id = 'chatgpt' | 'opencode-go' | 'openrouter';
type KeyId = Exclude<Id, 'chatgpt'>;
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
};
const KEY_SHAPE = /^[\x21-\x7e]{8,512}$/;

/** secret-tool with one second to answer; a missing or locked keyring counts as no. */
function secretTool(args: string[], input = ''): Promise<{ ok: boolean; out: string }> {
  return new Promise((done) => {
    const child = spawn('secret-tool', args, { stdio: ['pipe', 'pipe', 'ignore'], timeout: 1000, killSignal: 'SIGKILL' });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stdin.on('error', () => {});
    child.on('error', () => done({ ok: false, out: '' }));
    child.on('close', (code) => done({ ok: code === 0, out: out.trim() }));
    child.stdin.end(input);
  });
}

export class Connections {
  #dataDir: string;
  #keyStore: string;
  #version: string;
  #fetch: typeof fetch;
  #keys = new Map<KeyId, { key: string | null; until: number }>();
  #catalogs = new Map<Id, { at: number; models: Model[] }>();
  #refreshing = new Map<Id, Promise<void>>();
  #usage = new Map<KeyId, { at: number; usage?: Usage[]; problem?: string }>();

  #limited = new Map<string, Series>();

  constructor(opts: { dataDir: string; version: string; fetch?: typeof fetch; keyStore?: string }) {
    this.#dataDir = opts.dataDir;
    this.#keyStore = opts.keyStore || opts.dataDir;
    this.#version = opts.version;
    this.#fetch = opts.fetch ?? fetch;
  }

  list(): Promise<ConnectionInfo[]> {
    return Promise.all((['chatgpt', 'opencode-go', 'openrouter'] as const).map((id) => this.#info(id)));
  }

  async saveKey(id: string, key: string): Promise<ConnectionInfo> {
    if (id === 'chatgpt') return { ...(await this.#info(id)), note: 'ChatGPT uses your sign-in, not a key.' };
    const service = this.#keyed(id);
    const trimmed = key.trim();
    const problem = KEY_SHAPE.test(trimmed) ? await this.#check(service, trimmed) : 'That does not look like a key.';
    if (problem) return { ...(await this.#info(service)), state: 'error', note: problem };
    await this.#store(service, trimmed);
    this.#usage.delete(service);
    await this.#refresh(service);
    return this.#info(service);
  }

  async forget(id: string): Promise<void> {
    if (id === 'chatgpt') return;
    const service = this.#keyed(id);
    await rm(this.#keyFile(service), { force: true });
    await secretTool(['clear', ...this.#attributes(service)]);
    this.#keys.delete(service);
    this.#usage.delete(service);
  }

  async fxSettings(): Promise<{ json: object; env: string[] }> {
    const own = await ownSettings();
    const signedIn = this.#signedIn();
    const chatgpt = own.model ?? (signedIn ? (await this.#catalog('chatgpt'))[0]?.id : undefined);
    const providers: Json = {};
    const models: Record<string, string> = chatgpt ? { codex: chatgpt } : {};
    for (const service of ['opencode-go', 'openrouter'] as const) {
      if (!(await this.#key(service))) continue;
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
    const key = await this.#key(service);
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
    if (id === 'chatgpt') {
      const signedIn = this.#signedIn();
      return { id, name: 'ChatGPT', state: signedIn ? 'ready' : 'signed-out',
        note: signedIn ? undefined : 'Sign in to ChatGPT in fx.', models: models(await this.#catalog(id)) };
    }
    const info = { id, name: SERVICES[id].name, models: models(await this.#catalog(id)) };
    const key = await this.#key(id);
    if (!key) return { ...info, state: 'needs-key' };
    if (id !== 'opencode-go') return { ...info, state: 'ready' };
    const { usage, problem } = await this.#meters(key);
    if (problem) return { ...info, state: 'error', note: problem };
    const spent = usage?.find((meter) => meter.percent >= 100);
    return { ...info, state: 'ready', usage, note: spent ? `The limit for ${spent.label.toLowerCase()} is used up.` : undefined };
  }

  // "v2": the list's shape changed; an older file is not read.
  #listFile(id: Id): string {
    return join(this.#dataDir, `models-v2-${id}.json`);
  }

  /** The last list from the service, from memory or from disk. */
  #load(id: Id): { at: number; models: Model[] } | undefined {
    let cached = this.#catalogs.get(id);
    if (!cached) {
      try { cached = JSON.parse(readFileSync(this.#listFile(id), 'utf8')); } catch { /* none yet */ }
      if (cached) this.#catalogs.set(id, cached);
    }
    return cached;
  }

  /** Never waits for the network: the saved or bundled list now, a newer one next time. */
  async #catalog(id: Id): Promise<Model[]> {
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
    if (stale && (await this.#key(id))) void this.#refresh(id);
    return cached?.models.length ? cached.models : bundled(id);
  }

  #refresh(id: Id): Promise<void> {
    let running = this.#refreshing.get(id);
    if (running) return running;
    running = (async () => {
      let models: Model[] = [];
      try {
        if (id === 'chatgpt') models = await codexModels((await ownSettings()).model);
        else {
          const answer = await this.#fetch(SERVICES[id].list, { headers: { 'user-agent': `stolos/${this.#version}` }, signal: AbortSignal.timeout(8000) });
          if (answer.ok) models = (id === 'opencode-go' ? goModels : openRouterModels)(((await answer.json()) as Json).data);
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
      const answer = await this.#fetch(check, {
        headers: { authorization: `Bearer ${key}`, 'user-agent': `stolos/${this.#version}` },
        redirect: 'error', signal: AbortSignal.timeout(10_000),
      });
      await answer.body?.cancel();
      if (answer.ok) return null;
      if (answer.status === 401) return `${name} did not accept that key.`;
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

  #keyFile(service: KeyId): string {
    return join(this.#dataDir, 'keys', service);
  }

  // The data folder is part of the name, so a test or a second copy never touches his stored key.
  #attributes(service: KeyId): string[] {
    return ['app', 'stolos', 'connection', service, 'store', createHash('sha256').update(this.#keyStore).digest('hex').slice(0, 16)];
  }

  async #key(service: KeyId): Promise<string | null> {
    const known = this.#keys.get(service);
    if (known && Date.now() < known.until) return known.key;
    // A file exists only when the keyring did not take the latest key, so it wins.
    let key = await readFile(this.#keyFile(service), 'utf8').catch(() => '');
    if (!key) key = (await secretTool(['lookup', ...this.#attributes(service)])).out;
    const found = KEY_SHAPE.test(key) ? key : null;
    this.#keys.set(service, { key: found, until: found ? Infinity : Date.now() + 30_000 });
    return found;
  }

  async #store(service: KeyId, key: string): Promise<void> {
    const attributes = this.#attributes(service);
    const stored = (await secretTool(['store', `--label=Stolos ${SERVICES[service].name} key`, ...attributes], key)).ok
      && (await secretTool(['lookup', ...attributes])).out === key;
    const file = this.#keyFile(service);
    if (stored) await rm(file, { force: true });
    else {
      const folder = join(this.#dataDir, 'keys');
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await chmod(folder, 0o700);
      await rm(`${file}.new`, { force: true });
      await writeFile(`${file}.new`, key, { mode: 0o600, flag: 'wx' });
      await rename(`${file}.new`, file);
    }
    this.#keys.set(service, { key, until: Infinity });
  }
}
