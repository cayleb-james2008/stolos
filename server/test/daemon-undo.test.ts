// Killed in the middle of a turn: after restart the result lists what changed and Undo brings it all back.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const MAIN = path.join(REPO, "server", "src", "main.ts");
const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-acp.mjs");

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs: number, label: string): Promise<void> {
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

type Daemon = { child: ChildProcess; port: number; logs: () => string };

async function startDaemon(dataDir: string, dir: string): Promise<Daemon> {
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
  return d;
}

async function stopDaemon(d: Daemon, hard: boolean): Promise<void> {
  if (d.child.exitCode !== null || d.child.signalCode !== null) return;
  d.child.kill(hard ? "SIGKILL" : "SIGTERM");
  await waitFor(() => d.child.exitCode !== null || d.child.signalCode !== null, 5000, "daemon exit");
}

async function api<T>(d: Daemon, method: string, route: string, body?: unknown): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${d.port}${route}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  assert.ok(res.ok, `${method} ${route} failed: ${res.status} ${text}\n${d.logs()}`);
  return JSON.parse(text) as T;
}

test("a killed turn's three files are listed and all come back after restart", { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-undo-"));
  const dataDir = path.join(dir, "data");
  const projectDir = path.join(dir, "workspace");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(projectDir, { recursive: true });
  t.after(() => {
    for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(projectDir, ".gitignore"), ".fake-fx/\nsecret.db\n");
  fs.writeFileSync(path.join(projectDir, "one.js"), "one\n");
  fs.writeFileSync(path.join(projectDir, "two.js"), "two\n");
  fs.writeFileSync(path.join(projectDir, "secret.db"), "rows\n");
  execFileSync("git", ["init", "-q"], { cwd: projectDir });

  let d = await startDaemon(dataDir, dir);
  t.after(() => d.child.kill("SIGKILL"));
  const project = await api<{ project: { id: string } }>(d, "POST", "/api/projects", { path: projectDir });
  const created = await api<{ session: { id: string } }>(d, "POST", "/api/sessions", { projectId: project.project.id });
  const sessionId = created.session.id;
  const script = {
    do: [
      { write: ["one.js", "one changed\n"] },
      { write: ["two.js", "two changed\n"] },
      { sh: "rm secret.db" },
      { hang: true },
    ],
  };
  await api(d, "POST", `/api/sessions/${sessionId}/prompt`, { text: "go " + JSON.stringify(script) });
  await waitFor(
    () =>
      fs.readFileSync(path.join(projectDir, "one.js"), "utf8") === "one changed\n" &&
      fs.readFileSync(path.join(projectDir, "two.js"), "utf8") === "two changed\n" &&
      !fs.existsSync(path.join(projectDir, "secret.db")),
    10_000,
    "the turn's edits and delete",
  );
  await stopDaemon(d, true);
  for (const pid of running(projectDir)) try { process.kill(pid, "SIGKILL"); } catch {}

  d = await startDaemon(dataDir, dir);
  const page = await api<{ events: { type: string; data: any }[] }>(d, "GET", `/api/sessions/${sessionId}/events?limit=1000`);
  const turnId = page.events.find((e) => e.type === "turn.started")!.data.turnId as string;
  const changes = page.events.find((e) => e.type === "changes" && e.data.turnId === turnId);
  assert.ok(changes, "recovery wrote a changes event\n" + JSON.stringify(page.events));
  const files = changes.data.files as { path: string; status: string; kept?: boolean }[];
  assert.deepEqual(files.map((f) => [f.path, f.status]).sort(), [
    ["one.js", "changed"],
    ["secret.db", "deleted"],
    ["two.js", "changed"],
  ]);
  assert.equal(files.find((f) => f.path === "secret.db")?.kept, true);
  const result = page.events.findLast((e) => e.type === "result" && e.data.turnId === turnId)!;
  assert.equal(result.data.word, "STOPPED");
  assert.equal(result.data.undo.ready, true);
  assert.match(result.data.reason, /restarted before this finished\. Undo takes back what it had changed\. Your next message carries on/);

  const undone = await api<{ ok: boolean; restored: string[]; kept: unknown[] }>(d, "POST", `/api/sessions/${sessionId}/undo`, { turnId });
  assert.equal(undone.ok, true);
  assert.deepEqual([...undone.restored].sort(), ["one.js", "secret.db", "two.js"]);
  assert.deepEqual(undone.kept, []);
  assert.equal(fs.readFileSync(path.join(projectDir, "one.js"), "utf8"), "one\n");
  assert.equal(fs.readFileSync(path.join(projectDir, "two.js"), "utf8"), "two\n");
  assert.equal(fs.readFileSync(path.join(projectDir, "secret.db"), "utf8"), "rows\n");
  await stopDaemon(d, false);
});
