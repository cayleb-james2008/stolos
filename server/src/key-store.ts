// Where the keys of the model services are kept: his keyring, or a private file when there is none.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const KEY_SHAPE = /^[\x21-\x7e]{8,512}$/;
const ENV_KEYS: Record<string, string[]> = {
  'opencode-go': ['OPENCODE_API_KEY'],
  openrouter: ['OPENROUTER_API_KEY'],
  'nvidia-nim': ['NVIDIA_API_KEY', 'NGC_API_KEY'],
};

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

export class KeyStore {
  #dataDir: string;
  #store: string;
  #env?: Record<string, string | undefined>;
  #keys = new Map<string, { key: string | null; until: number }>();

  /** `store` names this set of keys: a test or a second copy never touches his. */
  constructor(dataDir: string, store: string, env?: Record<string, string | undefined>) {
    this.#dataDir = dataDir;
    this.#store = store;
    this.#env = env;
  }

  #file(service: string): string {
    return join(this.#dataDir, 'keys', service);
  }

  #attributes(service: string): string[] {
    return ['app', 'stolos', 'connection', service, 'store', createHash('sha256').update(this.#store).digest('hex').slice(0, 16)];
  }

  async get(service: string): Promise<string | null> {
    const known = this.#keys.get(service);
    if (known && Date.now() < known.until) return known.key;
    // A file exists only when the keyring did not take the latest key, so it wins.
    let key = await readFile(this.#file(service), 'utf8').catch(() => '');
    if (!key) key = (await secretTool(['lookup', ...this.#attributes(service)])).out;
    if (!key && this.#env) {
      for (const name of ENV_KEYS[service] ?? []) {
        const value = this.#env[name]?.trim();
        if (value) { key = value; break; }
      }
    }
    const found = KEY_SHAPE.test(key) ? key : null;
    this.#keys.set(service, { key: found, until: found ? Infinity : Date.now() + 30_000 });
    return found;
  }

  async set(service: string, name: string, key: string): Promise<void> {
    const attributes = this.#attributes(service);
    const stored = (await secretTool(['store', `--label=Stolos ${name} key`, ...attributes], key)).ok
      && (await secretTool(['lookup', ...attributes])).out === key;
    const file = this.#file(service);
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

  async forget(service: string): Promise<void> {
    await rm(this.#file(service), { force: true });
    await secretTool(['clear', ...this.#attributes(service)]);
    this.#keys.delete(service);
  }
}
