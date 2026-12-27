// Passes one model request from the box to the real service and streams the answer back, unchanged except
// for a failure that would keep fx trying for ever.
// The key is added here, outside the box. Nothing is logged and no error text comes from an exception.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export type Upstream = { base: string; key: string; headers: Record<string, string>; fetch: typeof fetch; limit: Limit };
/** What is needed to tell a lasting failure from a short one. `since` holds, per run, its unbroken series of them. */
export type Limit = { service: string; runId: string; since: Map<string, Series>; meterReset: number | null; tell?: (text: string) => void };
export type Series = { first: number; last: number; told: boolean };

const METHODS: Record<string, string> = { '/chat/completions': 'POST', '/responses': 'POST', '/models': 'GET' };
export const BODY_LIMIT = 30 * 1024 * 1024;
const DROP_REQUEST = /^(host|connection|keep-alive|transfer-encoding|content-length|accept-encoding|te|upgrade|expect|authorization|proxy-.*|cookie|x-api-key|user-agent|x-opencode-session)$/;
const DROP_RESPONSE = /^(connection|keep-alive|transfer-encoding|content-length|content-encoding|set-cookie|upgrade|trailer|proxy-.*)$/;

// fx retries a 429, a 5xx and a lost connection for ever and says nothing. One that lasts becomes a 402 or a 400,
// which ends the turn with these words.
const USED_UP = /usagelimit|quota|insufficient|balance|entitlement/i;
const LONG_WAIT_S = 120;
const BUSY_MS = 90_000;
const TELL_MS = 4_000;
const SERIES_GAP_MS = 60_000; // fx waits 30 s at most, so a longer silence means a new series

/** Whether fx should try again. The run hears why once, when it takes more than a moment. */
function tryAgain(limit: Limit, why: string): boolean {
  const now = Date.now();
  const known = limit.since.get(limit.runId);
  const series = known && now - known.last < SERIES_GAP_MS ? { ...known, last: now } : { first: now, last: now, told: false };
  if (now - series.first >= BUSY_MS) {
    limit.since.delete(limit.runId);
    return false;
  }
  if (!series.told && now - series.first >= TELL_MS) {
    series.told = true;
    limit.tell?.(why + ' Trying again.');
  }
  limit.since.set(limit.runId, series);
  return true;
}

/** When a used-up allowance is there again, as the end of a sentence about it. */
export function resetText(at: number | null): string {
  if (!at) return '';
  const date = new Date(at);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return ` It resets at ${time} on ${date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`;
}

/** The 402 body to send instead of a 429, or null to pass the 429 on so fx retries it. */
function finalLimit(retryAfter: string | null, text: string, limit: Limit): string | null {
  const now = Date.now();
  let type = '';
  try { type = String((JSON.parse(text) as { error?: { type?: unknown } }).error?.type ?? ''); } catch { /* not JSON */ }
  if (!/^[\w.-]{1,60}$/.test(type)) type = '';
  const seconds = !retryAfter ? 0 : /^\d+$/.test(retryAfter) ? Number(retryAfter) : (Date.parse(retryAfter) - now) / 1000 || 0;
  let message: string;
  if (seconds > LONG_WAIT_S || USED_UP.test(type)) {
    const reset = seconds > LONG_WAIT_S ? now + seconds * 1000 : limit.meterReset ?? (seconds > 0 ? now + seconds * 1000 : null);
    message = `${limit.service}: the ${/free/i.test(type) ? 'free ' : ''}usage limit is used up.${resetText(reset)}`;
  } else {
    if (tryAgain(limit, `${limit.service} is busy.`)) return null;
    message = `${limit.service} is too busy right now. Try again in a few minutes.`;
  }
  limit.since.delete(limit.runId);
  return JSON.stringify({ type: 'error', error: { type: type || 'UsageLimitError', message } });
}

export function refuse(res: ServerResponse, status: number, message: string): void {
  if (res.headersSent || res.destroyed) { res.destroy(); return; }
  res.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
  res.end(JSON.stringify({ error: { type: 'stolos', message } }));
}

/** Loopback base URL for an engine inside or outside the box to reach Stolos's key-injecting proxy. */
export function proxyUrlFor(connection: string, boxed: boolean, hostPort: number, insidePort: number): string {
  return `http://127.0.0.1:${boxed ? insidePort : hostPort}/m/${encodeURIComponent(connection)}/v1`;
}

/** Verify an API key against a keyed provider's check endpoint without leaking the key. */
export async function checkServiceKey(opts: {
  id: string; name: string; checkUrl: string; key: string; version: string; fetcher: typeof fetch;
}): Promise<string | null> {
  try {
    const nim = opts.id === 'nvidia-nim';
    const headers: Record<string, string> = { authorization: `Bearer ${opts.key}`, 'user-agent': `stolos/${opts.version}` };
    if (nim) headers['content-type'] = 'application/json';
    const answer = await opts.fetcher(opts.checkUrl, {
      method: nim ? 'POST' : 'GET', headers,
      body: nim ? JSON.stringify({ model: 'google/gemma-3-4b-it', messages: [{ role: 'user', content: 'hi' }], max_tokens: 1 }) : undefined,
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    await answer.body?.cancel();
    if (answer.ok || (nim && [400, 404, 429].includes(answer.status))) return null;
    if (answer.status === 401 || (nim && answer.status === 403)) return `${opts.name} did not accept that key.`;
    if (answer.status === 403 && opts.id === 'opencode-go') return 'That key has no active OpenCode Go plan.';
    return `${opts.name} answered with error ${answer.status}. Nothing was saved.`;
  } catch {
    return `Could not reach ${opts.name}. Nothing was saved.`;
  }
}

/** Fetch rolling/weekly/monthly usage meters for OpenCode Go. */
export async function fetchOpenCodeGoMeters(opts: {
  checkUrl: string; key: string; version: string; fetcher: typeof fetch;
}): Promise<{ usage?: { label: string; percent: number; resetsAt: string }[]; problem?: string }> {
  try {
    const answer = await opts.fetcher(opts.checkUrl, {
      headers: { authorization: `Bearer ${opts.key}`, 'user-agent': `stolos/${opts.version}` },
      redirect: 'error', signal: AbortSignal.timeout(2000),
    });
    if (answer.status === 401) return { problem: 'OpenCode no longer accepts this key.' };
    if (answer.status === 403) return { problem: 'This key has no active OpenCode Go plan.' };
    if (answer.ok) {
      const { usage } = (await answer.json()) as Record<string, any>;
      return {
        usage: ([['rolling', '5 hours'], ['weekly', 'This week'], ['monthly', 'This month']] as const)
          .filter(([name]) => typeof usage?.[name]?.percent === 'number')
          .map(([name, label]) => ({ label, percent: usage[name].percent, resetsAt: String(usage[name].resetsAt) })),
      };
    }
  } catch { /* usage is extra; connection stays ready */ }
  return {};
}

export function bearerIs(req: IncomingMessage, token: string): boolean {
  const given = Buffer.from(req.headers.authorization ?? '');
  const wanted = Buffer.from(`Bearer ${token}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** Only these exact paths exist. Returns the path, or null after answering 404 or 405. */
export function allowedPath(req: IncomingMessage, res: ServerResponse, rest: string): string | null {
  const path = `/${rest.split('?')[0]!.replace(/^\//, '')}`;
  if (!Object.hasOwn(METHODS, path)) refuse(res, 404, 'Not found.');
  else if (req.method !== METHODS[path]) refuse(res, 405, 'Method not allowed.');
  else return path;
  return null;
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer<ArrayBuffer> | null> {
  if (Number(req.headers['content-length'] ?? 0) > limit) return null;
  const chunks: Buffer[] = [];
  let size = 0;
  // Keep reading past the limit so the client gets the 413 instead of a reset.
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk);
  }
  return size > limit ? null : Buffer.concat(chunks);
}

export async function forward(req: IncomingMessage, res: ServerResponse, path: string, up: Upstream, limit = BODY_LIMIT): Promise<void> {
  if (res.destroyed) return; // the client left while the key was being read
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableFinished) abort.abort(); });
  try {
    const body = req.method === 'POST' ? await readBody(req, limit) : undefined;
    if (body === null) { req.resume(); refuse(res, 413, 'The request is too large.'); return; }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (value !== undefined && !DROP_REQUEST.test(name)) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
    for (const [name, value] of Object.entries(up.headers)) headers.set(name, value);
    headers.set('authorization', `Bearer ${up.key}`);
    headers.set('accept-encoding', 'identity');
    if (abort.signal.aborted) return;
    // A redirect could carry the key somewhere else, so it is an error.
    const answer = await up.fetch(up.base + path, { method: req.method!, headers, body, signal: abort.signal, redirect: 'error' });
    const out: Record<string, string> = {};
    answer.headers.forEach((value, name) => { if (!DROP_RESPONSE.test(name) && !value.includes(up.key)) out[name] = value; });
    if (answer.status >= 500 && !tryAgain(up.limit, `${up.limit.service} has trouble right now.`)) {
      refuse(res, 400, `${up.limit.service} has trouble right now. Try again in a few minutes.`);
      return;
    }
    if (answer.status !== 429 && answer.status < 500) up.limit.since.delete(up.limit.runId);
    if (answer.status >= 400) {
      // Some services quote the key back in errors. It must not reach the box.
      const text = (await answer.text()).replaceAll(up.key, '[hidden]');
      const final = answer.status === 429 ? finalLimit(answer.headers.get('retry-after'), text, up.limit) : null;
      if (final) res.writeHead(402, { 'content-type': 'application/json' });
      else res.writeHead(answer.status, out);
      res.end(final ?? text);
      return;
    }
    res.writeHead(answer.status, out);
    res.flushHeaders();
    if (!answer.body) { res.end(); return; }
    await pipeline(Readable.fromWeb(answer.body as import('node:stream/web').ReadableStream), res);
  } catch {
    if (abort.signal.aborted) return;
    if (tryAgain(up.limit, `No connection to ${up.limit.service}.`)) refuse(res, 502, 'Could not reach the model service.');
    else refuse(res, 400, `No connection to ${up.limit.service}. Check the internet, then send your message again.`);
  }
}
