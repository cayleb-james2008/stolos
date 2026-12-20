#!/usr/bin/env node
// Optional local real-fx smoke test. Never run in CI.
//
// Boots an isolated Stolos daemon on a free loopback port with temp data, a temp workspace under
// ~/Work/scratch and a nonexistent temp web root (so web/dist is not read or touched). It sends
// one no-tool prompt through the real `fx` binary and prints the result. It never touches the
// live daemon on :4780 or vault notes: it uses an empty temp vault directory.
//
// Usage:
//   npm run smoke:fx
//
// Environment:
//   FLEET_IDE_FX            optional exact fx binary path. If set, no fallback lookup is done.
//   FLEET_IDE_SMOKE_SCRATCH optional scratch root override for tests (default ~/Work/scratch).
//
// If fx is missing or not executable this prints a SKIP message and exits 0 before creating
// temp folders or spawning any process. A logged-out fx fails when the run starts; this script
// reports that failure and exits 1. The script itself does not probe login, read tokens or call
// the network; its only HTTP calls are loopback calls to the isolated daemon. The real fx agent
// turn may use the network as normal.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { isFxReady, resolveFxPath } from "../server/src/engine-fx.ts";

const repo = path.resolve(import.meta.dirname, "..");
const serverMain = path.join(repo, "server", "src", "main.ts");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findFx() {
  const explicit = process.env.FLEET_IDE_FX;
  if (explicit !== undefined && explicit !== "") return { path: explicit, ok: isFxReady(explicit) };
  const resolved = resolveFxPath();
  return { path: resolved === "fx" ? "fx (on PATH)" : resolved, ok: isFxReady(resolved) };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function main() {
  const found = findFx();
  if (!found.ok) {
    console.log(
      "SKIP: real fx smoke skipped: fx binary not found or not executable (" + found.path + "). Install fx, then retry.",
    );
    return;
  }
  const fxPath = found.path;
  const versionResult = spawnSync(fxPath, ["--version"], { encoding: "utf8", timeout: 5000 });
  const version = String(versionResult.stdout || versionResult.stderr || "").trim().split(/\r?\n/)[0] || "unknown";

  const scratchBase = process.env.FLEET_IDE_SMOKE_SCRATCH || path.join(os.homedir(), "Work", "scratch");
  fs.mkdirSync(scratchBase, { recursive: true });
  const tempRoot = fs.mkdtempSync(path.join(scratchBase, "fx-smoke-"));
  const workspace = path.join(tempRoot, "workspace");
  const dataDir = path.join(tempRoot, "data");
  const vault = path.join(tempRoot, "vault");
  const noWeb = path.join(tempRoot, "no-web-build");
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(vault, { recursive: true });

  const logTail = [];
  const appendLog = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (!line.trim()) continue;
      logTail.push(line.slice(0, 400));
      if (logTail.length > 20) logTail.shift();
    }
  };
  let daemon = null;
  let exitCode = 0;
  console.log("Real fx smoke: " + new Date().toISOString().slice(0, 10) + " fx " + version + " at " + fxPath);

  try {
    const port = await freePort();
    const base = "http://127.0.0.1:" + port;
    daemon = spawn(process.execPath, [serverMain], {
      cwd: repo,
      env: {
        ...process.env,
        FLEET_IDE_PORT: String(port),
        FLEET_IDE_DATA: dataDir,
        FLEET_IDE_FX: fxPath,
        FLEET_IDE_VAULT: vault,
        FLEET_IDE_WEB: noWeb,
        FLEET_IDE_IDLE_MS: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    daemon.stdout.on("data", appendLog);
    daemon.stderr.on("data", appendLog);

    let healthy = false;
    for (let i = 0; i < 100; i++) {
      if (daemon.exitCode !== null) break;
      try {
        const res = await fetch(base + "/api/health");
        if (res.ok) {
          healthy = true;
          break;
        }
      } catch {
        // still starting
      }
      await sleep(150);
    }
    if (!healthy) throw new Error("isolated daemon did not become healthy on " + base);

    const api = async (method, pathname, body) => {
      const res = await fetch(base + pathname, {
        method,
        headers: body !== undefined ? { "content-type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        // non-json
      }
      if (!res.ok) throw new Error(method + " " + pathname + " -> " + res.status + " " + ((json && json.error) || text));
      return json;
    };

    const project = (await api("POST", "/api/projects", { path: workspace })).project;
    const session = (await api("POST", "/api/sessions", { projectId: project.id })).session;
    let turnId = "";
    try {
      const started = await api("POST", "/api/sessions/" + session.id + "/prompt", {
        text: "Reply with the single word OK. Do not edit files or run commands.",
      });
      turnId = started.turnId || "";
    } catch (err) {
      throw new Error("run could not start: " + String((err && err.message) || err));
    }

    let ended = null;
    let sessionPage = null;
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      sessionPage = await api("GET", "/api/sessions/" + session.id);
      ended = sessionPage.events.find((ev) => ev.type === "turn.ended" && (!turnId || ev.data?.turnId === turnId)) || null;
      if (ended) break;
      await sleep(500);
    }
    if (!ended) throw new Error("timed out after 90s waiting for turn.ended");

    const stopReason = String(ended.data?.stopReason || "unknown");
    const status = String(sessionPage.session?.status || "unknown");
    const errorText = String(ended.data?.error || "");
    const notices = sessionPage.events
      .filter((ev) => ev.type === "notice" && ev.data?.text)
      .map((ev) => String(ev.data.text))
      .slice(-3);
    const agentText = sessionPage.events
      .filter((ev) => ev.type === "message.delta" && ev.data?.role === "agent" && ev.data?.text)
      .map((ev) => String(ev.data.text))
      .join("")
      .trim();
    if (stopReason !== "end_turn" || status !== "idle" || errorText) {
      const detail = [errorText, ...notices].filter(Boolean).join(" | ");
      throw new Error(
        "turn did not complete normally (stopReason=" + stopReason + ", session status=" + status + ")" + (detail ? ": " + detail : ""),
      );
    }
    console.log("Turn ended: stopReason " + stopReason + ", session status " + status);
    if (agentText) console.log("Agent reply: " + agentText.slice(0, 500));
    console.log("PASSED: real fx smoke completed one isolated turn");
  } catch (err) {
    exitCode = 1;
    console.error("FAILED: real fx smoke: " + String((err && err.message) || err));
    if (logTail.length) console.error("Daemon log tail:\n" + logTail.slice(-8).join("\n"));
  } finally {
    if (daemon && daemon.exitCode === null) {
      daemon.kill("SIGTERM");
      const exited = await Promise.race([
        new Promise((resolve) => daemon.once("exit", () => resolve(true))),
        sleep(5000).then(() => false),
      ]);
      if (!exited && daemon.exitCode === null) daemon.kill("SIGKILL");
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
  process.exitCode = exitCode;
}

await main();
