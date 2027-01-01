import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Connections } from '../src/connections.ts';

const KEY = 'sk-test-not-a-real-key-123456';
const RUN = 'run-token-abc';
const NO_KEYRING = 'exit 1';
const FX = (() => { try { return execFileSync('sh', ['-c', 'command -v fx'], { encoding: 'utf8' }).trim(); } catch { return ''; } })();

async function world(t: TestContext, keyring = NO_KEYRING) {
  const root = await mkdtemp(join(process.env.TMPDIR || tmpdir(), 'stolos-conn-'));
  const [home, bin, data] = [join(root, 'home'), join(root, 'bin'), join(root, 'data')];
  await mkdir(join(home, '.fx'), { recursive: true });
  await mkdir(bin);
  const script = async (name: string, body: string) => {
    await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`);
    await chmod(join(bin, name), 0o755);
  };
  await script('secret-tool', keyring);
  await script('fx', `echo '{"models":[{"id":"gpt-6-sol"},{"id":"gpt-6-luna"}]}'`);
  const before = { HOME: process.env.HOME, PATH: process.env.PATH };
  Object.assign(process.env, { HOME: home, PATH: `${bin}:${before.PATH}` });
  t.after(async () => { Object.assign(process.env, before); await rm(root, { recursive: true, force: true, maxRetries: 5 }); });
  return { root, home, data };
}
const json = (body: unknown, status = 200) => Response.json(body, { status });
const model = (id: string, extra: object = {}) => ({
  id, name: id.toUpperCase(), type: 'chat', limit: { context: 1_000_000, output: 1_000_000 },
  modalities: { input: ['text', 'image/png'], output: ['text'] },
  capabilities: { tools: { supported: true }, reasoning: { effort: ['max', 'low'] } },
  recommended_api: 'chat-completions', cost: { text: { input: { price: 1 }, output: { price: 2 } } }, go: { training: false }, ...extra,
});
const METER = { usage: { rolling: { percent: 30, resetsAt: '2026-12-21T15:00:00Z' }, weekly: { percent: 100, resetsAt: '2026-12-28T00:00:00Z' } } };
/** Stands in for the services: `key` is the only key they accept. */
function services(seen: string[] = [], list: object[] = [model('zz-other'), model('gpt-6-luna', { recommended_api: 'responses' }), model('deepseek-v4.1-flash')]): typeof fetch {
  return (async (input, init) => {
    const url = String(input);
    seen.push(url);
    if (url.endsWith('/models')) return json({ data: list });
    const auth = new Headers(init?.headers).get('authorization');
    return auth === `Bearer ${KEY}` ? json(METER) : json({ error: `bad key ${auth}` }, 401);
  }) as typeof fetch;
}
const make = (data: string, fetcher = services()) => new Connections({ dataDir: data, version: '1.2.3', fetch: fetcher });
const by = async (c: Connections, id: string) => (await c.list()).find((entry) => entry.id === id)!;

test('without keys: bundled models, his order first, nothing in the box', async (t) => {
  const { data } = await world(t);
  const seen: string[] = [];
  const connections = make(data, services(seen));
  const [claude, chatgpt, go, router, nim] = await connections.list();
  assert.deepEqual([claude!.state, chatgpt!.state, go!.state, router!.state, nim!.state], ['signed-out', 'signed-out', 'needs-key', 'needs-key', 'needs-key']);
  assert.deepEqual(go!.models.slice(0, 6).map((m) => m.id),
    ['deepseek-v4.1-flash', 'muse-ember-1.1', 'gpt-6-luna', 'claude-haiku-5-5', 'glm-5.4', 'kimi-k3.1-pro']);
  assert.deepEqual(go!.models.filter((m) => m.free).map((m) => m.id), []);
  assert.ok(go!.models.every((m) => !m.id.includes('contributor') && !m.id.includes('subq-savant')));
  assert.ok(router!.models.some((m) => m.id === 'z-ai/glm-5.3:free' && m.free));
  assert.ok(nim!.models.length === 7 && nim!.models.every((m) => m.free));
  assert.deepEqual(['muse-ember-1.1', 'glm-5.4'].map((id) => connections.fxModel('opencode-go', id).provider),
    ['opencode-go-responses', 'opencode-go']);
  assert.deepEqual(await connections.fxSettings(), { json: { provider: 'codex', providers: {}, models: {} }, env: [] });
  assert.deepEqual(seen, [], 'nothing is fetched for a service he has not set up');
});

test('a program that is not on the computer is said to be missing, not signed out', async (t) => {
  const { data, root } = await world(t);
  process.env.PATH = join(root, 'bin');
  const connections = make(data);
  const [opencode, gemini, chatgpt] = [await by(connections, 'opencode'), await by(connections, 'gemini'), await by(connections, 'chatgpt')];
  assert.deepEqual([opencode.state, opencode.missing, opencode.note], ['signed-out', true, 'Install OpenCode and sign in to a provider.']);
  assert.deepEqual([gemini.missing, gemini.note], [true, 'Install Gemini CLI, then run `gemini` once to sign in with Google.']);
  // fx is here and he has not signed in.
  assert.deepEqual([chatgpt.state, chatgpt.missing], ['signed-out', undefined]);
});
test('ChatGPT: signed in by the file being there; only three preferences come from his fx settings', async (t) => {
  const { home, data } = await world(t);
  await writeFile(join(home, '.fx', 'chatgpt-auth.json'), '');
  await writeFile(join(home, '.fx', 'settings.json'), JSON.stringify({ models: { codex: 'gpt-6-luna' }, effort: 'high', providers: { private: {} }, mcp: {} }));
  const connections = make(data);
  const first = await by(connections, 'chatgpt');
  assert.equal(first.state, 'ready');
  assert.equal(first.models[0]!.id, 'gpt-6-luna');
  for (let i = 0; i < 100 && (await by(connections, 'chatgpt')).models.length < 2; i++) await sleep(50);
  assert.deepEqual((await by(connections, 'chatgpt')).models.map((m) => m.id + ' ' + m.name), ['gpt-6-luna GPT-6 Luna', 'gpt-6-sol GPT-6 Sol']);
  assert.deepEqual((await connections.fxSettings()).json, { provider: 'codex', providers: {}, models: { codex: 'gpt-6-luna' }, effort: 'high' });
  assert.deepEqual(connections.fxModel('chatgpt', 'gpt-6-sol'), { provider: 'codex', model: 'gpt-6-sol' });
});

test('a key that does not work is not stored', async (t) => {
  const { data } = await world(t);
  for (const [fetcher, key, note] of [
    [services(), 'sk-wrong-key-000000', /did not accept/],
    [async () => json({}, 403), KEY, /no active OpenCode Go plan/],
    [async () => { throw new Error(`socket ${KEY}`); }, KEY, /Could not reach/],
    [services(), 'two words\nhere', /does not look like a key/],
  ] as [typeof fetch, string, RegExp][]) {
    const result = await make(data, fetcher).saveKey('opencode-go', key);
    assert.equal(result.state, 'error');
    assert.match(result.note!, note);
    assert.ok(!JSON.stringify(result).includes(key));
  }
  await assert.rejects(make(data).saveKey('nonsense', KEY), /Unknown connection/);
});

test('a working key goes to a private file, is never given back, and can be forgotten', async (t) => {
  const { data } = await world(t);
  const connections = make(data);
  const saved = await connections.saveKey('opencode-go', `  ${KEY}\n`);
  assert.equal(saved.state, 'ready');
  assert.deepEqual(saved.models.map((m) => m.id), ['deepseek-v4.1-flash', 'gpt-6-luna', 'zz-other']);
  assert.equal(await readFile(join(data, 'keys', 'opencode-go'), 'utf8'), KEY);
  assert.deepEqual([(await stat(join(data, 'keys', 'opencode-go'))).mode & 0o777, (await stat(join(data, 'keys'))).mode & 0o777], [0o600, 0o700]);
  const everything = JSON.stringify([saved, await connections.list(), await connections.fxSettings(), connections]);
  assert.ok(!everything.includes(KEY));
  assert.equal((await by(make(data), 'opencode-go')).state, 'ready', 'found again after a restart');
  await connections.forget('opencode-go');
  assert.deepEqual(await readdir(join(data, 'keys')), []);
  assert.equal((await by(connections, 'opencode-go')).state, 'needs-key');
});
test('a keyring that answers keeps the key and no file is written', async (t) => {
  const vault = 'f="$(dirname "$0")/vault"; case "$1" in store) cat > "$f";; lookup) cat "$f" 2>/dev/null;; clear) rm -f "$f";; esac';
  const { root, data } = await world(t, vault);
  await make(data).saveKey('openrouter', KEY);
  assert.equal(await readFile(join(root, 'bin', 'vault'), 'utf8'), KEY);
  await assert.rejects(stat(join(data, 'keys', 'openrouter')));
  assert.equal((await by(make(data), 'openrouter')).state, 'ready');
  await make(data).forget('openrouter');
  await assert.rejects(stat(join(root, 'bin', 'vault')));
});
test('a keyring that hangs is given one second, then the file is used', async (t) => {
  const { data } = await world(t, 'exec sleep 20');
  const started = Date.now();
  await make(data).saveKey('openrouter', KEY);
  assert.equal(await readFile(join(data, 'keys', 'openrouter'), 'utf8'), KEY);
  assert.ok(Date.now() - started < 4000);
});
test('usage is shown, kept for a minute, and a refused key shows as an error', async (t) => {
  const { data } = await world(t);
  const seen: string[] = [];
  const connections = make(data, services(seen));
  await connections.saveKey('opencode-go', KEY);
  const go = await by(connections, 'opencode-go');
  await connections.list();
  assert.deepEqual(go.usage, [{ label: '5 hours', percent: 30, resetsAt: '2026-12-21T15:00:00Z' }, { label: 'This week', percent: 100, resetsAt: '2026-12-28T00:00:00Z' }]);
  assert.match(go.note!, /this week is used up/);
  assert.equal(seen.filter((url) => url.endsWith('/usage')).length, 2, 'one to check the key, one for the meters');
  const refused = await by(make(data, async () => json({}, 401)), 'opencode-go');
  assert.equal(refused.state, 'error');
});
test('a slow model list never holds up list()', async (t) => {
  const { data } = await world(t);
  await mkdir(join(data, 'keys'), { recursive: true });
  await writeFile(join(data, 'keys', 'openrouter'), KEY);
  let release = () => {};
  const held = new Promise<Response>((done) => { release = () => done(json({ data: [] })); });
  assert.ok((await by(make(data, () => held), 'openrouter')).models.length >= 5);
  release();
});

test('the box settings: only usable models, two wires behind one name, small enough for fx, accepted by fx', async (t) => {
  const { home, data } = await world(t);
  const nothing = { cost: { text: { input: { price: 0 }, output: { price: 0 } } } };
  const goList = [model('deepseek-v4.1-flash'), model('gpt-6-luna', { recommended_api: 'responses' }), model('claude-x', { recommended_api: 'messages' }),
    model('x-free', nothing), model('x-contributor-free', { ...nothing, go: { training: true } }), model('unsaid', { go: {} }),
    model('decides', { type: 'decision' }), model('embeds', { type: 'embedding' }), model('blind', { capabilities: { tools: { supported: false } } })];
  const many = Array.from({ length: 500 }, (_, i) => ({
    id: `vendor/model-number-${i}`, name: `Model ${i}`, context_length: 200_000, created: i, supported_parameters: ['tools'],
    architecture: { input_modalities: ['text'], output_modalities: ['text'] }, top_provider: { max_completion_tokens: null },
    reasoning: { supported_efforts: ['max', 'xhigh', 'high', 'medium', 'low', 'minimal', 'none'] },
  }));
  const connections = make(data, (async (input) => json(String(input).includes('openrouter')
    ? { data: many } : { data: goList })) as typeof fetch);
  await mkdir(join(data, 'keys'), { recursive: true });
  for (const id of ['opencode-go', 'openrouter']) await writeFile(join(data, 'keys', id), KEY);
  await connections.list();
  for (let i = 0; i < 100 && (await readdir(data)).filter((name) => name.startsWith('models-v2-')).length < 2; i++) await sleep(20);
  const { json: settings, env } = await connections.fxSettings() as { json: any; env: string[] };
  assert.deepEqual(env, ['STOLOS_RUN_TOKEN']);
  const { providers } = settings;
  assert.deepEqual(Object.keys(providers['opencode-go'].model_metadata), ['deepseek-v4.1-flash', 'claude-x', 'x-free']);
  assert.deepEqual(Object.keys(providers['opencode-go-responses'].model_metadata), ['gpt-6-luna']);
  assert.deepEqual([providers['opencode-go'].protocol, providers['opencode-go-responses'].protocol], ['openai-chat-completions', 'openai-responses']);
  assert.equal(providers['opencode-go-responses'].base_url, 'http://127.0.0.1:4199/m/opencode-go/v1');
  assert.deepEqual(providers['opencode-go'].model_metadata['deepseek-v4.1-flash'].reasoning_efforts, { low: { reasoning_effort: 'low' }, max: { reasoning_effort: 'max' } });
  assert.deepEqual(providers['opencode-go-responses'].model_metadata['gpt-6-luna'].reasoning_efforts.max, { reasoning: { effort: 'max' } });
  assert.equal(providers['opencode-go'].model_metadata['deepseek-v4.1-flash'].max_output_tokens, 64_000);
  assert.equal(Object.keys(providers.openrouter.model_metadata).length, 80);
  assert.ok(JSON.stringify(settings).length < 64 * 1024);
  assert.ok(!JSON.stringify(settings).includes(KEY));
  assert.deepEqual(connections.fxModel('opencode-go', 'gpt-6-luna'), { provider: 'opencode-go-responses', model: 'gpt-6-luna' });
  assert.deepEqual(connections.fxModel('openrouter', 'openai/gpt-6-luna'), { provider: 'openrouter', model: 'openai/gpt-6-luna' });
  assert.deepEqual((await by(connections, 'opencode-go')).models.filter((m) => m.free).map((m) => m.id), ['x-free']);
  assert.equal(make(data).fxModel('opencode-go', 'gpt-6-luna').provider, 'opencode-go-responses', 'known after a restart, before any list()');
  if (!FX) return t.diagnostic('fx is not installed: its acceptance of the settings was not checked');
  await writeFile(join(home, '.fx', 'settings.json'), JSON.stringify(settings));
  for (const name of Object.keys(providers)) {
    const out = execFileSync(FX, ['models', '--json'], { env: { HOME: home, PATH: process.env.PATH, FX_PROVIDER: name, STOLOS_RUN_TOKEN: RUN }, encoding: 'utf8' });
    assert.equal(JSON.parse(out).count, Object.keys(providers[name].model_metadata).length, out);
  }
});

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
async function listen(t: TestContext, handler: Handler): Promise<string> {
  const server = createServer(handler);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** The daemon's side: a fake service behind the real proxy. */
async function proxied(t: TestContext, upstream: Handler, connection = 'opencode-go') {
  const { data } = await world(t);
  const service = await listen(t, upstream);
  await mkdir(join(data, 'keys'), { recursive: true });
  await writeFile(join(data, 'keys', connection), KEY);
  const connections = make(data, (input, init) => fetch(String(input).replace(/^https:\/\/(opencode\.ai|openrouter\.ai)/, service), init));
  const daemon = await listen(t, (req, res) => {
    const [, id, rest] = /^\/m\/([^/]+)\/v1(.*)$/.exec(req.url!)!;
    void connections.proxy(req, res, { connection: id!, rest: rest!, runId: 'run-7', token: RUN });
  });
  const call = (path: string, init: RequestInit = {}) => fetch(`${daemon}/m/${connection}/v1${path}`,
    { method: 'POST', body: '{}', ...init, headers: { authorization: `Bearer ${RUN}`, 'content-type': 'application/json', ...init.headers } });
  return { daemon, call, connections };
}

test('proxy: swaps the run token for the key, names the client, leaves body and answer alone', async (t) => {
  const got: { url?: string; headers?: IncomingMessage['headers']; body?: string } = {};
  const { call } = await proxied(t, async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    Object.assign(got, { url: req.url, headers: req.headers, body });
    res.writeHead(201, { 'content-type': 'text/event-stream', 'x-request-id': 'r1', 'set-cookie': 'a=b' });
    res.end('data: {"x":1}\n\ndata: [DONE]\n\n');
  });
  const sent = '{"model":"deepseek-v4.1-flash",  "messages":[]}';
  const answer = await call('/chat/completions', { body: sent, headers: { cookie: 'c=d', 'x-api-key': 'z', 'x-custom': 'kept' } });
  assert.equal(answer.status, 201);
  assert.equal(await answer.text(), 'data: {"x":1}\n\ndata: [DONE]\n\n');
  assert.deepEqual([answer.headers.get('x-request-id'), answer.headers.get('set-cookie')], ['r1', null]);
  assert.deepEqual([got.url, got.body], ['/inference/go/openai/v1/chat/completions', sent]);
  const h = got.headers!;
  assert.deepEqual([h.authorization, h['x-opencode-session'], h['user-agent'], h['x-custom'], h.cookie, h['x-api-key']],
    [`Bearer ${KEY}`, 'run-7', 'stolos/1.2.3', 'kept', undefined, undefined]);
});

test('proxy: the answer arrives piece by piece, and stopping either end stops the other', async (t) => {
  let upstreamClosed: () => void;
  const closed = new Promise<void>((done) => { upstreamClosed = done; });
  let kill = () => {};
  const { call } = await proxied(t, (_req, res) => {
    res.on('close', () => upstreamClosed());
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: first\n\n');
    kill = () => res.destroy();
  });
  const abort = new AbortController();
  const reader = (await call('/responses', { signal: abort.signal })).body!.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: first\n\n');
  abort.abort();
  await closed;
  const second = (await call('/responses')).body!.getReader();
  await second.read();
  kill();
  await assert.rejects(async () => { while (!(await second.read()).done); });
});

test('proxy: everything else is refused and errors never carry the key', async (t) => {
  let hits = 0;
  const { call, daemon, connections } = await proxied(t, (req, res) => {
    hits++;
    if (req.url!.endsWith('/models')) { res.writeHead(302, { location: 'http://127.0.0.1:1/' }); res.end(); return; }
    res.writeHead(403, { 'content-type': 'application/json', 'x-echo': KEY });
    res.end(JSON.stringify({ error: `no plan for ${KEY}` }));
  });
  for (const path of ['/embeddings', '/chat/completions/x', '/..%2fusage', '/responses%2f..', '']) assert.equal((await call(path)).status, 404, path);
  assert.equal((await call('/models')).status, 405);
  assert.equal((await call('/responses', { headers: { authorization: 'Bearer other' } })).status, 401);
  assert.equal((await fetch(`${daemon}/m/__proto__/v1/responses`, { method: 'POST', headers: { authorization: `Bearer ${RUN}` } })).status, 404);
  assert.equal(hits, 0);
  const denied = await call('/responses?x=1');
  assert.deepEqual([denied.status, await denied.text(), denied.headers.get('x-echo')], [403, '{"error":"no plan for [hidden]"}', null]);
  const redirected = await call('/models', { method: 'GET', body: null });
  assert.equal(redirected.status, 502);
  assert.ok(!(await redirected.text()).includes(KEY));
  await connections.forget('opencode-go');
  assert.match(await (await call('/responses')).text(), /No key for OpenCode Go/);
});

test('proxy: a body over 30 MB is refused before it reaches the service', async (t) => {
  let hits = 0;
  const { daemon } = await proxied(t, (_req, res) => { hits++; res.end(); }, 'openrouter');
  // Without a length header, so the proxy has to count.
  const status = await new Promise<number>((done, fail) => {
    const req = request(`${daemon}/m/openrouter/v1/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${RUN}` } },
      (res) => { res.resume(); done(res.statusCode!); });
    req.on('error', fail);
    for (let i = 0; i < 31; i++) req.write(Buffer.alloc(1024 * 1024));
    req.end();
  });
  assert.equal(status, 413); assert.equal(hits, 0);
});
