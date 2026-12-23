// Shared helpers for running a local Stolos app in the learning measurement.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function freePort() {
  return new Promise((donePort, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => donePort(port));
    });
  });
}

export async function api(port, url, body, timeout = 120_000) {
  const res = await fetch("http://127.0.0.1:" + port + url, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || url + " answered " + res.status);
  return json;
}

/** A fresh project copy, an empty data folder, and the model the app uses. */
export function seedBase(runRoot, root, family, connection, model) {
  const projectDir = path.join(runRoot, "project");
  fs.cpSync(path.resolve(root, family.project), projectDir, { recursive: true });
  const data = path.join(runRoot, "data");
  const vault = path.join(runRoot, "vault");
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  fs.mkdirSync(vault, { recursive: true });
  const state = {
    version: 1,
    projects: [{ id: "p_" + family.id, path: projectDir, name: family.id, addedAt: 1 }],
    sessions: [],
    settings: { model: { connection, model } },
  };
  fs.writeFileSync(path.join(data, "state.json"), JSON.stringify(state));
  return { projectDir, data, vault };
}

/** Start one app process on its own port and data folder, and wait until it answers. */
export async function startApp({ root, keyStore, data, vault, port, practiceMs }) {
  const app = spawn(process.execPath, [path.join(root, "server/src/main.ts")], {
    env: {
      ...process.env,
      FLEET_IDE_KEY_STORE: keyStore,
      FLEET_IDE_PORT: String(port),
      FLEET_IDE_DATA: data,
      FLEET_IDE_VAULT: vault,
      FLEET_IDE_PRACTICE_MS: String(practiceMs),
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let err = "";
  app.stderr.on("data", (chunk) => (err = (err + String(chunk)).slice(-4000)));
  for (let i = 0; ; i++) {
    try {
      await api(port, "/api/health", undefined, 2000);
      break;
    } catch (error) {
      if (i > 150 || app.exitCode !== null) throw new Error("app did not start: " + err.slice(-500));
      await sleep(100);
    }
  }
  let stopped = false;
  return {
    get stderr() {
      return err;
    },
    get exitCode() {
      return app.exitCode;
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      if (app.exitCode === null) {
        app.kill("SIGTERM");
        await Promise.race([new Promise((done) => app.once("exit", done)), sleep(3000)]);
      }
      if (app.exitCode === null) {
        app.kill("SIGKILL");
        await Promise.race([new Promise((done) => app.once("exit", done)), sleep(1000)]);
      }
    },
  };
}
