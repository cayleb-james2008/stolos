// Start and stop the real server for tests that kill it and start it again.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export const REPO = path.resolve(import.meta.dirname, "..", "..");
const MAIN = path.join(REPO, "server", "src", "main.ts");
const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-acp.mjs");
process.env.STOLOS_OPENCODE_SERVICE = "off"; // never the chats in his OpenCode

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

export async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch {
      // try again until the deadline
    }
    await sleep(25);
  }
  throw new Error("timed out waiting for " + label);
}

export function running(folder: string): number[] {
  return fs.readdirSync("/proc").map(Number).filter((pid) => {
    if (!Number.isInteger(pid) || pid === process.pid) return false;
    try {
      return fs.readFileSync("/proc/" + pid + "/cmdline", "utf8").includes(folder);
    } catch {
      return false;
    }
  });
}

export type Daemon = { child: ChildProcess; port: number; logs: () => string };

export async function startDaemon(dataDir: string, dir: string, opts: { env?: NodeJS.ProcessEnv; waitRecovered?: boolean } = {}): Promise<Daemon> {
  const port = await freePort();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FLEET_IDE_PORT: String(port),
    FLEET_IDE_DATA: dataDir,
    FLEET_IDE_FX: FAKE_FX,
    FLEET_IDE_FX_VERSION: "",
    FLEET_IDE_IDLE_MS: "0",
    FLEET_IDE_VAULT: path.join(dir, "vault"),
    FLEET_IDE_FLEET_REPO: path.join(dir, "no-fleet"),
    PATH: (process.env.PATH || "").split(":").filter((d) => !d.endsWith("/.local/bin")).join(":"),
    ...opts.env,
  };
  fs.mkdirSync(env.FLEET_IDE_VAULT!, { recursive: true });
  const child = spawn(process.execPath, [MAIN], { cwd: REPO, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  child.stdout?.on("data", (d: Buffer) => (logs += d.toString()));
  child.stderr?.on("data", (d: Buffer) => (logs += d.toString()));
  const d: Daemon = { child, port, logs: () => logs };
  try {
    await waitFor(async () => {
      if (child.exitCode !== null || child.signalCode !== null) throw new Error("daemon exited: " + logs);
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      return res.ok;
    }, 10_000, "daemon health");
  } catch (err) {
    child.kill("SIGKILL"); // on a busy computer it may still come up, and nobody would end it
    throw err;
  }
  // The app answers at once; unless asked to, wait until recovery of the previous process is done.
  if (opts.waitRecovered !== false) {
    await waitFor(async () => {
      const res = await fetch(`http://127.0.0.1:${port}/api/state`);
      const state = (await res.json()) as { sessions: { status: string }[] };
      return !state.sessions.some((s) => s.status === "running" || s.status === "attention");
    }, 10_000, "recovery");
  }
  return d;
}

export async function stopDaemon(d: Daemon, hard: boolean): Promise<void> {
  if (d.child.exitCode !== null || d.child.signalCode !== null) return;
  d.child.kill(hard ? "SIGKILL" : "SIGTERM");
  await waitFor(() => d.child.exitCode !== null || d.child.signalCode !== null, 5000, "daemon exit");
}

export async function api<T>(d: Daemon, method: string, route: string, body?: unknown): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${d.port}${route}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  assert.ok(res.ok, `${method} ${route} failed: ${res.status} ${text}\n${d.logs()}`);
  return JSON.parse(text) as T;
}
