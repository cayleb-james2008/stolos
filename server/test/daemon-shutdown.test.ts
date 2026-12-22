import test from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fxVersion } from "../src/run/fx.ts";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const MAIN = path.join(REPO, "server", "src", "main.ts");
const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-acp.mjs");

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function freePort(): Promise<number> {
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

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function waitDead(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true;
    await sleep(20);
  }
  return !isAlive(pid);
}

async function waitFor(check: () => boolean, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (check()) return;
    } catch {
      // try again until the deadline
    }
    await sleep(25);
  }
  throw new Error("timed out waiting for " + label);
}

/** Every process whose command line names this folder: pasta and bwrap carry the project path. */
function running(folder: string): number[] {
  return fs.readdirSync("/proc").map(Number).filter((pid) => {
    if (!Number.isInteger(pid) || pid === process.pid) return false;
    try {
      return fs.readFileSync("/proc/" + pid + "/cmdline", "utf8").includes(folder);
    } catch {
      return false;
    }
  });
}

type Daemon = {
  child: ChildProcess;
  port: number;
  workspaceDir: string;
  dir: string;
  logs: () => string;
};

async function waitHealthy(d: Daemon, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (d.child.exitCode !== null || d.child.signalCode !== null) {
      throw new Error("daemon exited before health: " + d.logs());
    }
    try {
      const res = await fetch(`http://127.0.0.1:${d.port}/api/health`);
      if (res.ok) return;
    } catch {} // not listening yet
    await sleep(25);
  }
  throw new Error("timed out waiting for daemon health: " + d.logs());
}

function stubbornFxSource(): string {
  return (
    "#!/usr/bin/env node\n" +
    'import fs from "node:fs";\n' +
    'import readline from "node:readline";\n' +
    'if (process.argv.includes("--version")) { process.stdout.write("0.0.1-stubborn\\n"); process.exit(0); }\n' +
    'process.on("SIGTERM", () => {});\n' +
    "setInterval(() => {}, 1000);\n" +
    "const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');\n" +
    "const rl = readline.createInterface({ input: process.stdin });\n" +
    'rl.on("line", (line) => {\n' +
    "  let msg;\n" +
    "  try { msg = JSON.parse(line); } catch { return; }\n" +
    '  if (msg.method === "initialize") out({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {}, close: {}, systemPrompt: {} } }, agentInfo: { name: "stubborn-fx", version: "0.0.0" } } });\n' +
    '  else if (msg.method === "session/new") out({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "stubborn_session_" + process.pid, configOptions: [] } });\n' +
    '  else if (msg.id !== undefined) out({ jsonrpc: "2.0", id: msg.id, result: {} });\n' +
    "});\n"
  );
}

async function startDaemon(opts: { ignoreTerm: boolean }): Promise<Daemon> {
  const dir = tempDir("fleet-shutdown-");
  const dataDir = path.join(dir, "data");
  const workspaceDir = path.join(dir, "workspace");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });
  const port = await freePort();
  let fxPath = FAKE_FX;
  if (opts.ignoreTerm) {
    fxPath = path.join(workspaceDir, "stubborn-fx.mjs");
    fs.writeFileSync(fxPath, stubbornFxSource(), { mode: 0o755 });
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FLEET_IDE_PORT: String(port),
    FLEET_IDE_DATA: dataDir,
    FLEET_IDE_FX: fxPath,
    FLEET_IDE_FX_VERSION: "",
    FLEET_IDE_IDLE_MS: "0",
    // No real fx on the path: the model list must not be asked for from a test.
    PATH: (process.env.PATH || "").split(":").filter((d) => !d.endsWith("/.local/bin")).join(":"),
  };
  const child = spawn(process.execPath, [MAIN], {
    cwd: REPO,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout?.on("data", (d: Buffer) => {
    logs += d.toString();
  });
  child.stderr?.on("data", (d: Buffer) => {
    logs += d.toString();
  });
  const daemon: Daemon = { child, port, workspaceDir, dir, logs: () => logs };
  try {
    await waitHealthy(daemon, 10_000);
  } catch (err) {
    cleanupDaemon(daemon);
    throw err;
  }
  return daemon;
}
async function startFxSession(d: Daemon): Promise<void> {
  const headers = { "content-type": "application/json" };
  const projectRes = await fetch(`http://127.0.0.1:${d.port}/api/projects`, {
    method: "POST",
    headers,
    body: JSON.stringify({ path: d.workspaceDir }),
  });
  const projectText = await projectRes.text();
  assert.ok(projectRes.ok, "create project failed: " + projectText + "\n" + d.logs());
  const projectId = (JSON.parse(projectText) as { project: { id: string } }).project.id;
  const sessionRes = await fetch(`http://127.0.0.1:${d.port}/api/sessions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ projectId }),
  });
  const sessionText = await sessionRes.text();
  assert.ok(sessionRes.ok, "create session failed: " + sessionText + "\n" + d.logs());
  const body = JSON.parse(sessionText) as { session?: { id?: string } };
  assert.ok(body.session?.id, "session id missing: " + sessionText);
  const sent = await fetch(`http://127.0.0.1:${d.port}/api/sessions/${body.session!.id}/prompt`, { method: "POST", headers, body: JSON.stringify({ text: "hello" }) });
  assert.ok(sent.ok, "prompt failed: " + sent.status + " " + (await sent.text()));
  await waitFor(() => running(d.workspaceDir).length > 0, 5000, "no fx process for the run");
  await sleep(600);
}

function waitExit(child: ChildProcess, timeoutMs: number): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  return new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child.exitCode, signal: child.signalCode });
      return;
    }
    const cleanup = () => {
      clearTimeout(timer);
      child.off("exit", onExit);
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      cleanup();
      resolve({ code, signal });
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("timed out waiting for daemon exit"));
    }, timeoutMs);
    child.once("exit", onExit);
  });
}

function cleanupDaemon(d: Daemon): void {
  if (d.child.exitCode === null && d.child.signalCode === null) {
    try {
      d.child.kill("SIGKILL");
    } catch {
      // already gone
    }
  }
  for (const pid of running(d.workspaceDir)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
  try {
    fs.rmSync(d.dir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
}

test("daemon SIGTERM waits for a SIGTERM-ignoring fx child to exit", async () => {
  const d = await startDaemon({ ignoreTerm: true });
  try {
    await startFxSession(d);
    const started = Date.now();
    assert.equal(d.child.kill("SIGTERM"), true);
    const exit = await waitExit(d.child, 5000);
    const elapsed = Date.now() - started;
    assert.equal(exit.code, 0, "daemon exits cleanly: " + d.logs());
    assert.ok(elapsed < 5000, "daemon shutdown is bounded, took " + elapsed + " ms");
    await waitFor(() => running(d.workspaceDir).length === 0, 1000, "fx child must be gone after daemon exit");
  } finally {
    cleanupDaemon(d);
  }
});

test("daemon SIGTERM stops promptly with a normal fx child", async () => {
  const d = await startDaemon({ ignoreTerm: false });
  try {
    await startFxSession(d);
    const started = Date.now();
    assert.equal(d.child.kill("SIGTERM"), true);
    const exit = await waitExit(d.child, 3000);
    const elapsed = Date.now() - started;
    assert.equal(exit.code, 0, "daemon exits cleanly: " + d.logs());
    assert.ok(elapsed < 1200, "normal stop should be prompt, took " + elapsed + " ms");
    await waitFor(() => running(d.workspaceDir).length === 0, 1000, "normal fx child must be gone after daemon exit");
  } finally {
    cleanupDaemon(d);
  }
});

test("the version check escalates to SIGKILL for a SIGTERM-ignoring executable", async () => {
  const dir = tempDir("fleet-probe-");
  const pidFile = path.join(dir, "probe.pid");
  const script = path.join(dir, "stubborn-fx.mjs");
  fs.writeFileSync(
    script,
    "#!/usr/bin/env node\n" +
      'import fs from "node:fs";\n' +
      `fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\n` +
      'process.on("SIGTERM", () => {});\n' +
      "setInterval(() => {}, 1000);\n",
  );
  fs.chmodSync(script, 0o755);
  let pid = 0;
  try {
    const started = Date.now();
    void fxVersion(script);
    await waitFor(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, "utf8").trim().length > 0, 3000, "probe pidfile");
    pid = Number(fs.readFileSync(pidFile, "utf8").trim());
    assert.ok(pid > 0, "probe child pid missing");
    assert.equal(await waitDead(pid, 5000), true, "probe child must be killed within timeout and grace");
    assert.ok(Date.now() - started <= 5000, "probe cleanup is bounded");
  } finally {
    if (pid > 0) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // already gone
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the version check still reports what fx says", async () => {
  assert.equal(await fxVersion(FAKE_FX), "0.0.99-fake");
});
