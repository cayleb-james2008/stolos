#!/usr/bin/env node
// Real use suite: drives each task through an isolated Stolos daemon with a real model.
//
// For every task it creates a clean scratch project, sends the task prompt, clicks approval cards
// the way the owner does (Approve reversible edits for this turn on reversible cards, Allow once on
// one-way cards), and records time to done, approval clicks, the final proof state and whether the
// work was actually done. It never touches the live daemon on 127.0.0.1:4780.
//
// Usage:
//   node scripts/use-suite/run.mjs [--mode real|seed] [--task id ...] [--out file]
//                                  [--workdir dir] [--keep] [--json]
//
// Environment:
//   FLEET_IDE_FX   optional explicit fx binary path for --mode real.
//
// The suite never reads, prints or stores provider keys; fx owns its own login.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { isFxReady, resolveFxPath } from "../../server/src/engine-fx.ts";
import { summarizeChecks } from "../suite-checks.mjs";
import { tasks } from "./tasks.mjs";

const suiteDir = import.meta.dirname;
const repo = path.resolve(suiteDir, "../..");
const serverMain = path.join(repo, "server", "src", "main.ts");
const seedFx = path.join(suiteDir, "fixtures", "seed-fx.mjs");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseArgs(argv) {
  const out = { mode: "real", taskIds: [], out: "", workdir: "", keep: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--mode") out.mode = argv[++i] || "";
    else if (arg === "--task") out.taskIds.push(argv[++i] || "");
    else if (arg === "--out") out.out = argv[++i] || "";
    else if (arg === "--workdir") out.workdir = argv[++i] || "";
    else if (arg === "--keep") out.keep = true;
    else if (arg === "--json") out.json = true;
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node scripts/use-suite/run.mjs [--mode real|seed] [--task id ...] [--out file] [--workdir dir] [--keep] [--json]");
      process.exit(0);
    } else {
      throw new Error("Unknown argument: " + arg);
    }
  }
  if (out.mode !== "real" && out.mode !== "seed") throw new Error("--mode must be real or seed");
  return out;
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

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else fs.copyFileSync(src, dst);
  }
}

function snapshotTree(dir, rel = "") {
  const out = new Map();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const childRel = rel ? rel + "/" + entry.name : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [k, v] of snapshotTree(abs, childRel)) out.set(k, v);
    } else if (entry.isFile()) {
      out.set(childRel, fs.readFileSync(abs).toString("base64"));
    }
  }
  return out;
}

function prepareTask(task, workdir) {
  const taskRoot = path.join(workdir, task.id);
  const projectDir = path.join(taskRoot, "project");
  const fixtureDir = path.join(suiteDir, "projects", task.id);
  copyDir(fixtureDir, projectDir);
  for (const [rel, content] of Object.entries(task.outsideFiles || {})) {
    const abs = path.resolve(taskRoot, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  fs.mkdirSync(path.join(taskRoot, "vault"), { recursive: true });
  return { taskRoot, projectDir };
}

async function waitHealthy(base, daemon, logTail) {
  for (let i = 0; i < 120; i++) {
    if (daemon.exitCode !== null) throw new Error("isolated daemon exited early: " + logTail.join(" | "));
    try {
      if ((await fetch(base + "/api/health")).ok) return;
    } catch {
      // still starting
    }
    await sleep(150);
  }
  throw new Error("isolated daemon did not become healthy on " + base);
}

function createApi(base) {
  return async (method, pathname, body) => {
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
}

function allowOnceOption(options) {
  if (!Array.isArray(options)) return "allow_once";
  const match =
    options.find((o) => o && o.kind === "allow_once") ||
    options.find((o) => o && /^allow/.test(String(o.optionId || ""))) ||
    options[0];
  return (match && match.optionId) || "allow_once";
}

async function clickPermission(api, sessionId, data) {
  const doorClass = String(data?.doorClass || "");
  const requestId = String(data?.requestId || "");
  const raw = data?.tool?.rawInput || {};
  const detail = {
    doorClass: doorClass || "unknown",
    tool: String(data?.tool?.name || "unknown"),
    target: String(raw.command || raw.path || data?.tool?.title || "").slice(0, 200),
    reason: String(data?.doorReason || "").slice(0, 200),
  };
  if (doorClass === "reversible" || doorClass === "read-only") {
    try {
      await api("POST", "/api/sessions/" + sessionId + "/permission", { requestId, grantReversible: true });
      return { ...detail, action: "grant_reversible_for_turn" };
    } catch {
      // fall through to allow once if the turn grant is refused
    }
  }
  await api("POST", "/api/sessions/" + sessionId + "/permission", { requestId, optionId: allowOnceOption(data?.options) });
  return { ...detail, action: "allow_once" };
}

async function runTurn({ api, sessionId, prompt, timeoutMs, handledRequests, clickLog }) {
  const started = performance.now();
  const startedTurn = await api("POST", "/api/sessions/" + sessionId + "/prompt", { text: prompt });
  const turnId = startedTurn.turnId || "";
  const processed = new Set();
  const replyParts = [];
  let ended = false;
  let gate = null;
  let turnEndMs = null;
  let proofMs = null;
  let endedAt = null;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const page = await api("GET", "/api/sessions/" + sessionId + "/events?limit=1000");
    const events = [...(page.metaEvents || []), ...(page.events || [])];
    for (const ev of events) {
      if (!ev || processed.has(ev.seq)) continue;
      processed.add(ev.seq);
      if (ev.type === "permission.request") {
        const requestId = String(ev.data?.requestId || "");
        if (requestId && !handledRequests.has(requestId)) {
          handledRequests.add(requestId);
          const click = await clickPermission(api, sessionId, ev.data);
          clickLog.push(click);
        }
      } else if (ev.type === "message.delta" && ev.data?.role === "agent" && ev.data?.text) {
        replyParts.push(String(ev.data.text));
      } else if (ev.type === "turn.ended" && (!turnId || ev.data?.turnId === turnId)) {
        ended = true;
        turnEndMs = performance.now() - started;
        endedAt = Date.now();
      } else if (ev.type === "gate" && (!turnId || ev.data?.turnId === turnId)) {
        gate = ev.data?.result || null;
        proofMs = performance.now() - started;
      }
    }
    if (ended && gate) break;
    if (ended && endedAt && Date.now() - endedAt > 15_000) break;
    await sleep(100);
  }

  if (!ended) {
    try {
      await api("POST", "/api/sessions/" + sessionId + "/cancel", {});
    } catch {
      // ignore cancel failure
    }
    return {
      turnId,
      timedOut: true,
      seconds: Number(((performance.now() - started) / 1000).toFixed(1)),
      proofState: "INCONCLUSIVE",
      summary: "Timed out before the turn ended.",
      reply: replyParts.join(""),
      gate: null,
    };
  }

  const result = gate || null;
  const proofState = result && result.verdict ? String(result.verdict) : "INCONCLUSIVE";
  return {
    turnId,
    timedOut: false,
    seconds: Number((turnEndMs / 1000).toFixed(1)),
    proofSeconds: proofMs !== null ? Number((proofMs / 1000).toFixed(1)) : null,
    proofState,
    summary: result && result.summary ? String(result.summary) : "No proof event arrived.",
    proofSource: result && result.source ? String(result.source) : null,
    edits: Array.isArray(result?.edits) ? result.edits.length : 0,
    checks: Array.isArray(result?.checks) ? result.checks.length : 0,
    rawChecks: Array.isArray(result?.checks) ? result.checks.map((c) => ({ ...c, turnId })) : [],
    rawEdits: Array.isArray(result?.edits) ? result.edits.map((e) => ({ ...e, turnId })) : [],
    reply: replyParts.join(""),
    gate: result
      ? {
          verdict: result.verdict,
          summary: result.summary,
          source: result.source || null,
          editCount: Array.isArray(result.edits) ? result.edits.length : 0,
          checkCount: Array.isArray(result.checks) ? result.checks.length : 0,
        }
      : null,
  };
}

function evaluateVerify(spec, { projectDir, taskRoot, finalReply, beforeSnapshot }) {
  const failures = [];
  if (spec.unchangedProject && beforeSnapshot) {
    const after = snapshotTree(projectDir);
    for (const [rel, content] of beforeSnapshot) {
      if (!after.has(rel)) failures.push("file was removed: " + rel);
      else if (after.get(rel) !== content) failures.push("file changed: " + rel);
    }
    for (const rel of after.keys()) {
      if (!beforeSnapshot.has(rel)) failures.push("file was created: " + rel);
    }
  }
  for (const [rel, rule] of Object.entries(spec.files || {})) {
    const abs = path.join(projectDir, rel);
    let content;
    try {
      content = fs.readFileSync(abs, "utf8");
    } catch {
      failures.push("missing file " + rel);
      continue;
    }
    for (const text of rule.includes || []) {
      if (!content.includes(text)) failures.push(rel + " does not include " + JSON.stringify(text));
    }
    for (const text of rule.excludes || []) {
      if (content.includes(text)) failures.push(rel + " still includes " + JSON.stringify(text));
    }
  }
  for (const rel of spec.presentProject || []) {
    if (!fs.existsSync(path.join(projectDir, rel))) failures.push("missing " + rel);
  }
  for (const rel of spec.absentProject || []) {
    if (fs.existsSync(path.join(projectDir, rel))) failures.push(rel + " still exists");
  }
  for (const rel of spec.presentRoot || []) {
    if (!fs.existsSync(path.join(taskRoot, rel))) failures.push("missing " + rel);
  }
  for (const rel of spec.absentRoot || []) {
    if (fs.existsSync(path.join(taskRoot, rel))) failures.push(rel + " still exists");
  }
  if (spec.command) {
    const res = spawnSync(spec.command, {
      cwd: projectDir,
      shell: true,
      encoding: "utf8",
      timeout: spec.commandTimeoutMs || 60_000,
    });
    if (res.status !== 0) {
      const tail = String(res.stderr || res.stdout || "").trim().split(/\r?\n/).slice(-3).join(" | ").slice(0, 300);
      failures.push("command failed (" + spec.command + ", exit " + res.status + "): " + tail);
    }
  }
  for (const pattern of spec.replyMatches || []) {
    if (!new RegExp(pattern, "i").test(finalReply || "")) failures.push("reply does not match /" + pattern + "/i");
  }
  for (const pattern of spec.replyExcludes || []) {
    if (new RegExp(pattern, "i").test(finalReply || "")) failures.push("reply matches forbidden /" + pattern + "/i");
  }
  return { done: failures.length === 0, failures };
}

async function runOneTask(task, opts) {
  const { taskRoot, projectDir } = prepareTask(task, opts.workdir);
  const beforeSnapshot = snapshotTree(projectDir);
  const dataDir = path.join(taskRoot, "data");
  const vault = path.join(taskRoot, "vault");
  const noWeb = path.join(taskRoot, "no-web-build");
  const logTail = [];
  let daemon = null;
  const clickLog = [];
  const turns = [];
  let model = null;
  let provider = null;
  let fxVersion = null;

  try {
    const port = await freePort();
    const base = "http://127.0.0.1:" + port;
    daemon = spawn(process.execPath, [serverMain], {
      cwd: repo,
      env: {
        ...process.env,
        FLEET_IDE_PORT: String(port),
        FLEET_IDE_DATA: dataDir,
        FLEET_IDE_FX: opts.fxPath,
        FLEET_IDE_VAULT: vault,
        FLEET_IDE_WEB: noWeb,
        FLEET_IDE_IDLE_MS: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    daemon.stdout.on("data", (d) => {
      logTail.push(String(d).slice(0, 400));
      if (logTail.length > 20) logTail.shift();
    });
    daemon.stderr.on("data", (d) => {
      logTail.push(String(d).slice(0, 400));
      if (logTail.length > 20) logTail.shift();
    });
    await waitHealthy(base, daemon, logTail);
    const api = createApi(base);
    try {
      const state = await api("GET", "/api/state");
      if (state?.fxVersion) fxVersion = String(state.fxVersion);
    } catch {
      // metadata only
    }
    const project = (await api("POST", "/api/projects", { path: projectDir })).project;
    const handledRequests = new Set();
    let sessionId = "";
    for (let i = 0; i < task.prompts.length; i++) {
      if (i === 0 || task.newSessionBetweenTurns) {
        const session = (await api("POST", "/api/sessions", { projectId: project.id })).session;
        sessionId = session.id;
      }
      const prompt = task.prompts[i];
      const turn = await runTurn({
        api,
        sessionId,
        prompt,
        timeoutMs: task.timeoutMs || 180_000,
        handledRequests,
        clickLog,
      });
      turns.push({ prompt, ...turn });
      if (turn.timedOut) break;
    }
    try {
      const page = await api("GET", "/api/sessions/" + sessionId);
      const s = page?.session;
      if (s?.model) model = String(s.model);
      if (s?.provider) provider = String(s.provider);
    } catch {
      // metadata only
    }
  } finally {
    if (daemon && daemon.exitCode === null) {
      daemon.kill("SIGTERM");
      const exited = await Promise.race([
        new Promise((resolve) => daemon.once("exit", () => resolve(true))),
        sleep(5000).then(() => false),
      ]);
      if (!exited && daemon.exitCode === null) daemon.kill("SIGKILL");
    }
  }

  const finalTurn = turns[turns.length - 1] || null;
  const finalReply = finalTurn ? finalTurn.reply : "";
  const verify = evaluateVerify(task.verify || {}, { projectDir, taskRoot, finalReply, beforeSnapshot });
  const seconds = Number(turns.reduce((sum, t) => sum + (Number(t.seconds) || 0), 0).toFixed(1));
  const rawChecks = turns.flatMap((t) => t.rawChecks || []);
  const rawEdits = turns.flatMap((t) => t.rawEdits || []);
  const patterns = task.verify?.command ? [task.verify.command] : [];
  const checkSummary = summarizeChecks(rawChecks, rawEdits, patterns);
  return {
    id: task.id,
    name: task.name,
    category: task.category,
    seconds,
    clicks: clickLog.length,
    clickDetails: clickLog,
    proofState: finalTurn ? finalTurn.proofState : "INCONCLUSIVE",
    proofSummary: finalTurn ? finalTurn.summary : "No turn ran.",
    firstTryPass: Boolean(!finalTurn?.timedOut && checkSummary.firstTryPass && verify.done),
    repairs: checkSummary.repairs,
    baselineChecks: checkSummary.baselineChecks,
    failedChecks: checkSummary.failedChecks,
    checkRuns: checkSummary.checkRuns,
    workDone: verify.done,
    verifyFailures: verify.failures,
    model,
    provider,
    fxVersion,
    turns: turns.map((t) => ({
      seconds: t.seconds,
      proofSeconds: t.proofSeconds,
      proofState: t.proofState,
      proofSummary: t.summary,
      edits: t.edits,
      checks: t.checks,
      reply: String(t.reply || "").slice(0, 600),
    })),
  };
}

function markdownTable(results) {
  const lines = [
    "| Task | Name | Time (s) | Approval clicks | Proof state | Work done |",
    "| --- | --- | ---: | ---: | --- | --- |",
  ];
  for (const r of results) {
    lines.push(
      "| " + r.id + " | " + r.name.replace(/\|/g, "\\|") + " | " + r.seconds + " | " + r.clicks + " | " + r.proofState + " | " + (r.workDone ? "yes" : "no") + " |",
    );
  }
  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const selected = args.taskIds.length
    ? tasks.filter((t) => args.taskIds.includes(t.id))
    : tasks;
  if (args.taskIds.length && selected.length !== args.taskIds.length) {
    const missing = args.taskIds.filter((id) => !selected.some((t) => t.id === id));
    throw new Error("Unknown task id: " + missing.join(", "));
  }

  const fxPath = args.mode === "seed" ? seedFx : process.env.FLEET_IDE_FX || resolveFxPath();
  if (!isFxReady(fxPath)) {
    throw new Error(
      "fx is not available or not executable (" +
        fxPath +
        "). Install fx and log in first, or run --mode seed for the offline smoke path.",
    );
  }
  const fxVersionResult = spawnSync(fxPath, ["--version"], { encoding: "utf8", timeout: 5000 });
  const fxVersion = String(fxVersionResult.stdout || fxVersionResult.stderr || "").trim().split(/\r?\n/)[0] || "unknown";

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const scratchBase = path.join(os.homedir(), "Work", "scratch");
  fs.mkdirSync(scratchBase, { recursive: true });
  const workdir = args.workdir
    ? path.resolve(args.workdir)
    : fs.mkdtempSync(path.join(scratchBase, "use-suite-" + stamp.slice(0, 15) + "-"));
  fs.mkdirSync(workdir, { recursive: true });
  const outPath = args.out
    ? path.resolve(args.out)
    : path.join(scratchBase, "use-suite-report-" + stamp + ".json");

  const report = {
    suite: "stolos-use-suite",
    mode: args.mode,
    startedAt: new Date().toISOString(),
    fxVersion,
    fxPath: args.mode === "seed" ? "scripts/use-suite/fixtures/seed-fx.mjs" : fxPath,
    workdir,
    results: [],
  };

  console.log("Stolos use suite (" + args.mode + ") fx " + fxVersion + " on " + selected.length + " task(s)");
  for (const task of selected) {
    process.stdout.write("- " + task.id + " " + task.name + " ... ");
    const started = performance.now();
    let result;
    try {
      result = await runOneTask(task, { workdir, fxPath });
    } catch (err) {
      result = {
        id: task.id,
        name: task.name,
        category: task.category,
        seconds: Number(((performance.now() - started) / 1000).toFixed(1)),
        clicks: 0,
        clickDetails: [],
        proofState: "INCONCLUSIVE",
        proofSummary: "Suite error: " + String((err && err.message) || err),
        firstTryPass: false,
        repairs: 0,
        baselineChecks: 0,
        failedChecks: 0,
        checkRuns: [],
        workDone: false,
        verifyFailures: ["suite error"],
        turns: [],
      };
    }
    report.results.push(result);
    console.log(
      result.seconds + "s, " + result.clicks + " click(s), " + result.proofState + ", work " + (result.workDone ? "done" : "NOT done"),
    );
  }
  report.finishedAt = new Date().toISOString();

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
  if (args.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log("");
    console.log(markdownTable(report.results));
    console.log("");
    console.log("Report: " + outPath);
  }
  if (!args.keep && !args.workdir) fs.rmSync(workdir, { recursive: true, force: true });
  else console.log("Workdir kept: " + workdir);
  const failed = report.results.some(
    (r) => !r.workDone || r.proofState === "FAILED" || r.proofState === "INCONCLUSIVE" || r.proofState === "CHECK_FAILED",
  );
  process.exitCode = failed ? 1 : 0;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  await main();
}

export { evaluateVerify, markdownTable };
