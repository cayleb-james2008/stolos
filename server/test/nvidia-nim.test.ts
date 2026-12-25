import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Connections, KEY_IDS } from '../src/connections.ts';
import { KeyStore } from '../src/key-store.ts';
import { bundled, isFreeModel, nvidiaModels, openRouterModels } from '../src/model-catalog.ts';

const KEY = 'nvapi-test-key-0123456789';

async function world(t: TestContext) {
  const root = await mkdtemp(join(process.env.TMPDIR || tmpdir(), 'stolos-nim-'));
  const [home, bin, data] = [join(root, 'home'), join(root, 'bin'), join(root, 'data')];
  await mkdir(join(home, '.fx'), { recursive: true });
  await mkdir(bin);
  await writeFile(join(bin, 'secret-tool'), '#!/bin/sh\nexit 1\n');
  await chmod(join(bin, 'secret-tool'), 0o755);
  const before = { HOME: process.env.HOME, PATH: process.env.PATH };
  Object.assign(process.env, { HOME: home, PATH: `${bin}:${before.PATH}` });
  t.after(async () => { Object.assign(process.env, before); await rm(root, { recursive: true, force: true, maxRetries: 5 }); });
  return { root, home, data };
}

test('KEY_IDS and bundled lists include nvidia-nim and OpenRouter :free models', () => {
  assert.deepEqual([...KEY_IDS], ['opencode-go', 'openrouter', 'nvidia-nim']);
  const nim = bundled('nvidia-nim');
  assert.equal(nim.length, 7);
  assert.ok(nim.every((m) => m.free && isFreeModel('nvidia-nim', m)));
  const or = bundled('openrouter');
  const orFree = or.filter((m) => m.free).map((m) => m.id);
  for (const id of [
    'z-ai/glm-5.3:free', 'recursive/flint-v1.1:free', 'nvidia/nemotron-3-ultra-550b-a55b:free',
    'nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free', 'google/gemma-4-31b-it:free',
  ]) assert.ok(orFree.includes(id), id);
  assert.ok(!bundled('opencode-go').some((m) => m.id.includes('subq-savant')));
  assert.equal(isFreeModel('claude', { id: 'x:free', free: true }), false);
  assert.equal(isFreeModel('chatgpt', { id: 'x:free', free: true }), false);
  assert.equal(isFreeModel('openrouter', { id: 'vendor/m:free', free: false }), true);
  assert.equal(isFreeModel('opencode-go', { id: 'vendor-free', free: false }), true);
});

test('openRouterModels keeps :free, drops ~ and non-free :, and reserves up to 25 free slots before capping at 80', () => {
  const row = (id: string, created: number, prompt = '1', completion = '1') => ({
    id, name: id, created, context_length: 128_000, supported_parameters: ['tools'],
    architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    top_provider: { max_completion_tokens: 8192 }, pricing: { prompt, completion },
  });
  const data = [
    ...Array.from({ length: 30 }, (_, i) => row(`free/m-${i}:free`, i, '0', '0')),
    ...Array.from({ length: 100 }, (_, i) => row(`paid/m-${i}`, 1000 + i, '1', '1')),
    row('bad/alias~v1:free', 2000, '0', '0'),
    row('bad/exact:exacto', 2001, '1', '1'),
    row('bad/alias~v2', 2002, '1', '1'),
  ];
  const models = openRouterModels(data);
  assert.equal(models.length, 80);
  assert.equal(models.filter((m) => m.free).length, 25);
  assert.equal(models.filter((m) => !m.free).length, 55);
  assert.ok(models.every((m) => !m.id.includes('~') && !m.id.endsWith(':exacto')));
  assert.ok(models.slice(0, 25).every((m) => m.id.endsWith(':free')));
});

test('nvidiaModels filters non-chat IDs, marks remaining free, and caps at 40', () => {
  const ids = [
    'nvidia/llama-3.1-nemotron-embed-1b', 'nvidia/rerank-qa', 'meta/llama-guard-3',
    'nvidia/cosmos-1', 'nvidia/riva-translate', 'nvidia/parakeet-asr', 'openai/whisper-large',
    'black-forest-labs/flux.1-dev', 'stabilityai/sdxl-turbo', 'bigcode/starcoder2-15b',
    'nvidia/nvclip', 'nvidia/boltz2', 'nvidia/alphafold2', 'nvidia/diffdock',
    ...Array.from({ length: 45 }, (_, i) => `vendor/chat-${i}`),
    'nvidia/nemotron-3.5-super-vl-120b-a12b',
  ];
  const models = nvidiaModels(ids.map((id) => ({ id })));
  assert.equal(models.length, 40);
  assert.ok(models.every((m) => m.free && m.id.startsWith('vendor/chat-') || m.id.includes('nemotron-3.5-super-vl')));
  assert.ok(models.every((m) => !/embed|rerank|guard|cosmos|translate|parakeet|whisper|flux|sdxl|starcoder2|nvclip|boltz|alphafold|diffdock/i.test(m.id)));
});

test('Connections validates nvidia-nim key via POST /v1/chat/completions and refreshes with bearer auth', async (t) => {
  const { data } = await world(t);
  const calls: Array<{ url: string; method?: string; auth: string | null; body?: string }> = [];
  const makeFetch = (checkStatus: number): typeof fetch => (async (input, init) => {
    const url = String(input);
    calls.push({ url, method: init?.method, auth: new Headers(init?.headers).get('authorization'), body: typeof init?.body === 'string' ? init.body : undefined });
    if (url.endsWith('/models')) {
      return Response.json({ data: [{ id: 'nvidia/nemotron-3-ultra-550b-a55b' }, { id: 'nvidia/embed-qa' }] });
    }
    return new Response('{}', { status: checkStatus });
  }) as typeof fetch;

  for (const status of [401, 403]) {
    const res = await new Connections({ dataDir: data, version: '1.0.0', fetch: makeFetch(status) }).saveKey('nvidia-nim', KEY);
    assert.equal(res.state, 'error');
    assert.match(res.note!, /NVIDIA NIM did not accept that key/);
  }
  for (const status of [200, 400, 404, 429]) {
    const dir = join(data, `s-${status}`);
    const res = await new Connections({ dataDir: dir, version: '1.0.0', fetch: makeFetch(status) }).saveKey('nvidia-nim', KEY);
    assert.equal(res.state, 'ready', `status ${status}`);
  }
  const checkCall = calls.find((c) => c.url === 'https://integrate.api.nvidia.com/v1/chat/completions')!;
  assert.equal(checkCall.method, 'POST');
  assert.equal(checkCall.auth, `Bearer ${KEY}`);
  assert.equal(JSON.parse(checkCall.body!).model, 'google/gemma-3-4b-it');
  const listCall = calls.find((c) => c.url === 'https://integrate.api.nvidia.com/v1/models')!;
  assert.equal(listCall.auth, `Bearer ${KEY}`);
  const fx = await new Connections({ dataDir: join(data, 's-200'), version: '1.0.0', fetch: makeFetch(200) }).fxSettings() as { json: any; env: string[] };
  assert.deepEqual(fx.env, ['STOLOS_RUN_TOKEN']);
  assert.equal(fx.json.providers['nvidia-nim'].base_url, 'http://127.0.0.1:4199/m/nvidia-nim/v1');
  assert.deepEqual(Object.keys(fx.json.providers['nvidia-nim'].model_metadata), ['nvidia/nemotron-3-ultra-550b-a55b']);
});

test('KeyStore reads env vars in order without writing to disk, and file wins over env', async (t) => {
  const { data } = await world(t);
  const envStore = new KeyStore(data, data, {
    OPENCODE_API_KEY: 'opencode-env-key',
    OPENROUTER_API_KEY: 'openrouter-env-key',
    NGC_API_KEY: 'ngc-fallback-key',
  });
  assert.equal(await envStore.get('opencode-go'), 'opencode-env-key');
  assert.equal(await envStore.get('openrouter'), 'openrouter-env-key');
  assert.equal(await envStore.get('nvidia-nim'), 'ngc-fallback-key');
  await assert.rejects(readdir(join(data, 'keys')));

  const primary = new KeyStore(data, data, { NVIDIA_API_KEY: 'nvidia-primary-key', NGC_API_KEY: 'ngc-fallback-key' });
  assert.equal(await primary.get('nvidia-nim'), 'nvidia-primary-key');

  await mkdir(join(data, 'keys'), { recursive: true });
  await writeFile(join(data, 'keys', 'nvidia-nim'), 'file-saved-key');
  const fileWins = new KeyStore(data, data, { NVIDIA_API_KEY: 'nvidia-primary-key' });
  assert.equal(await fileWins.get('nvidia-nim'), 'file-saved-key');

  const conn = new Connections({
    dataDir: join(data, 'env-conn'), version: '1.0.0', env: { NVIDIA_API_KEY: KEY },
    fetch: (async () => Response.json({ data: [{ id: 'nvidia/nemotron-3-ultra-550b-a55b' }] })) as typeof fetch,
  });
  const nim = (await conn.list()).find((c) => c.id === 'nvidia-nim')!;
  assert.equal(nim.state, 'ready');
  await sleep(20);
  await assert.rejects(readdir(join(data, 'env-conn', 'keys')));
});
