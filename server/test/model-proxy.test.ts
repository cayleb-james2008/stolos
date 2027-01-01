import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { Connections } from '../src/connections.ts';

const FX = (() => { try { return execFileSync('sh', ['-c', 'command -v fx'], { encoding: 'utf8' }).trim(); } catch { return ''; } })();
const FREE = { type: 'error', error: { type: 'FreeUsageLimitError', message: 'Free usage limit reached. ...' } };
const SHORT = { type: 'error', error: { type: 'RateLimitError', message: 'slow down' } };
/** null: the service cannot be reached. */
type Answer = { status: number; body: unknown; retryAfter?: string } | null;

/** The real Connections and proxy, with a service that answers whatever `next` says. */
async function world(t: TestContext) {
  const root = await mkdtemp(join(process.env.TMPDIR || tmpdir(), 'stolos-429-'));
  await mkdir(join(root, 'data', 'keys'), { recursive: true });
  await mkdir(join(root, 'home', '.fx'), { recursive: true });
  await writeFile(join(root, 'data', 'keys', 'opencode-go'), 'sk-test-not-a-real-key');
  const before = process.env.HOME;
  process.env.HOME = join(root, 'home');
  const service = { next: { status: 429, body: FREE } as Answer, hits: 0, weekly: 0, told: [] as string[] };
  const connections = new Connections({
    dataDir: join(root, 'data'), version: '1',
    fetch: (async (input) => {
      if (String(input).endsWith('/usage')) return Response.json({ usage: { weekly: { percent: service.weekly, resetsAt: '2099-03-02T12:00:00Z' } } });
      if (String(input).endsWith('/v1/models')) return Response.json({ data: [] });
      service.hits++;
      if (!service.next) throw new Error('getaddrinfo ENOTFOUND');
      const { status, body, retryAfter } = service.next;
      return Response.json(body, { status, headers: retryAfter ? { 'retry-after': retryAfter } : {} });
    }) as typeof fetch,
  });
  const server = createServer((req, res) => {
    const rest = /^\/m\/opencode-go\/v1\/(.*)$/.exec(req.url!)?.[1];
    // Another test that runs beside this one may still ask a server that had this port before.
    if (rest === undefined) return void res.writeHead(404).end();
    void connections.proxy(req, res, { connection: 'opencode-go', rest, runId: String(req.headers['x-run'] ?? 'run-1'), tell: (text) => service.told.push(text) });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    process.env.HOME = before;
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/m/opencode-go/v1`;
  const ask = async (run = 'run-1') => {
    const answer = await fetch(`${url}/responses`, { method: 'POST', body: '{}', headers: { 'x-run': run } });
    return { status: answer.status, retryAfter: answer.headers.get('retry-after'), body: await answer.json() as { error: { type: string; message: string } } };
  };
  return { root, url, service, connections, ask };
}

test('a used-up limit becomes a 402 that says when it resets', async (t) => {
  const { service, connections, ask } = await world(t);
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 21, 14, 0) });
  service.next = { status: 429, body: FREE, retryAfter: '4352' };
  const free = await ask();
  assert.deepEqual([free.status, free.retryAfter, free.body.error.type], [402, null, 'FreeUsageLimitError']);
  assert.match(free.body.error.message, /^OpenCode Go: the free usage limit is used up\. It resets at 15:12 on Monday,? 21 December\.$/);
  service.next = { status: 429, body: SHORT, retryAfter: '121' };
  assert.equal((await ask()).status, 402, 'a long wait is enough, whatever the type says');
  service.next = { status: 429, body: { error: { type: 'insufficient_quota' } } };
  assert.equal((await ask()).body.error.message, 'OpenCode Go: the usage limit is used up.');
  service.weekly = 100;
  await connections.list();
  assert.match((await ask()).body.error.message, /It resets at .+ 2 March\.$/, 'from the meters when the service gives no time');
});

test('short 429s pass through for 90 seconds per run, then end the turn', async (t) => {
  const { service, ask } = await world(t);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  service.next = { status: 429, body: SHORT, retryAfter: '2' };
  const first = await ask();
  assert.deepEqual([first.status, first.retryAfter, first.body], [429, '2', SHORT]);
  for (let second = 30; second < 90; second += 30) {
    t.mock.timers.setTime(1_000_000 + second * 1000);
    assert.equal((await ask()).status, 429);
  }
  t.mock.timers.setTime(1_000_000 + 91_000);
  assert.equal((await ask('run-2')).status, 429, 'another run has its own count');
  const last = await ask();
  assert.deepEqual([last.status, last.body.error], [402, { type: 'RateLimitError', message: 'OpenCode Go is too busy right now. Try again in a few minutes.' }]);
  assert.equal((await ask()).status, 429, 'the next turn starts fresh');
  // A success, or a long silence, ends the series.
  service.next = { status: 200, body: {} };
  t.mock.timers.setTime(1_200_000);
  await ask();
  service.next = { status: 429, body: SHORT };
  for (const at of [1_240_000, 1_280_000, 1_400_000]) {
    t.mock.timers.setTime(at);
    assert.equal((await ask()).status, 429);
  }
});

test('a lost connection and a broken service are told after a moment and end the turn after 90 seconds', async (t) => {
  const { service, ask } = await world(t);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  let now = 1_000_000;
  for (const [next, status, why, final] of [
    [null, 502, 'No connection to OpenCode Go.', 'No connection to OpenCode Go. Check the internet, then send your message again.'],
    [{ status: 503, body: { error: {} } }, 503, 'OpenCode Go has trouble right now.', 'OpenCode Go has trouble right now. Try again in a few minutes.'],
  ] as [Answer, number, string, string][]) {
    service.next = next;
    service.told = [];
    const at = async (seconds: number) => (t.mock.timers.setTime(now + seconds * 1000), ask());
    assert.equal((await at(0)).status, status);
    assert.equal((await at(1)).status, status);
    assert.deepEqual(service.told, [], 'a hiccup is not worth a word');
    for (const seconds of [6, 14, 30, 58, 85]) assert.equal((await at(seconds)).status, status);
    assert.deepEqual(service.told, [why + ' Trying again.']);
    const last = await at(114);
    assert.deepEqual([last.status, last.body.error.message], [400, final]);
    now += 1_000_000;
  }
});

test('real fx: the turn ends at once as a refusal with that message', { skip: !FX && 'fx is not installed' }, async (t) => {
  const { root, url, service, connections } = await world(t);
  service.next = { status: 429, body: FREE, retryAfter: '4352' };
  const settings = JSON.stringify((await connections.fxSettings()).json).replaceAll('http://127.0.0.1:4199/m/opencode-go/v1', url);
  await writeFile(join(root, 'home', '.fx', 'settings.json'), settings);
  for (const model of ['deepseek-v4.1-flash', 'muse-ember-1.1']) {
    const before = service.hits;
    const pick = connections.fxModel('opencode-go', model);
    const fx = spawn(FX, ['acp', '--permission-mode', 'full-access', '--provider', pick.provider, '--model', pick.model],
      { cwd: root, env: { HOME: join(root, 'home'), PATH: process.env.PATH, STOLOS_RUN_TOKEN: 'run-token' }, stdio: ['pipe', 'pipe', 'ignore'], timeout: 30_000 });
    t.after(() => { fx.kill('SIGKILL'); });
    let said = '';
    const stop = await new Promise<string>((done, fail) => {
      const send = (id: number, method: string, params: object) => fx.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      let buffer = '';
      fx.on('exit', () => fail(new Error(`fx stopped early: ${said}`)));
      fx.stdout.on('data', (chunk) => {
        const lines = (buffer + chunk).split('\n');
        buffer = lines.pop()!;
        for (const message of lines.filter(Boolean).map((line) => JSON.parse(line))) {
          if (message.params?.update?.sessionUpdate === 'agent_message_chunk') said += message.params.update.content.text;
          if (message.id === 1) send(2, 'session/new', { cwd: root, mcpServers: [] });
          if (message.id === 2) send(3, 'session/prompt', { sessionId: message.result.sessionId, prompt: [{ type: 'text', text: 'hello' }] });
          if (message.id === 3) done(message.result?.stopReason ?? JSON.stringify(message.error));
        }
      });
      send(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} });
    });
    fx.kill('SIGKILL');
    t.diagnostic(`${model}: ${JSON.stringify(said)}`);
    assert.equal(stop, 'refusal');
    assert.match(said, /^API request failed · HTTP 402 · FreeUsageLimitError: OpenCode Go: the free usage limit is used up\. It resets at /);
    assert.equal(service.hits - before, 1, 'one request, no retries');
  }
});
