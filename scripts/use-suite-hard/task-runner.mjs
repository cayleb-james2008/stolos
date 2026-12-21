// One hard-suite task: seed the project, run its prompt chain through an isolated daemon with
// real fx, answer approval cards, and evaluate the independent work-done check.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { performance } from "node:perf_hooks";
import { clickPermission, copyDir, createApi, fetchAllEvents, freePort, sleep, waitHealthy } from "./harness.mjs";
import { extractMetrics } from "./metrics.mjs";
import { evaluateVerify, snapshotTree } from "./verify.mjs";

function prepareTask(task, workdir, suiteDir) {
  const taskRoot = path.join(workdir, task.id);
  const projectDir = path.join(taskRoot, "project");
  copyDir(path.join(suiteDir, "projects", task.id), projectDir);
  fs.mkdirSync(path.join(taskRoot, "vault"), { recursive: true });
  return { taskRoot, projectDir };
}

async function runPromptChain({ api, sessionId, prompt, timeoutMs }) {
  const clickLog = [];
  const handledRequests = new Set();
  const events = new Map();
  const promptStartAt = Date.now();
  const started = performance.now();
  const startedTurn = await api("POST", "/api/sessions/" + sessionId + "/prompt", { text: prompt });
  const initialTurnId = startedTurn.turnId || "";
  const deadline = Date.now() + timeoutMs;
  let latestGateTurnId = "";
  let lastActivityAt = Date.now();
  let settled = false;

  while (Date.now() < deadline) {
    const page = await api("GET", "/api/sessions/" + sessionId + "/events?limit=1000");
    const batch = [...(page.metaEvents || []), ...(page.events || [])].filter(
      (ev) => ev && Number.isFinite(ev.seq) && !events.has(ev.seq),
    );
    if (batch.length) {
      for (const ev of batch) events.set(ev.seq, ev);
      lastActivityAt = Date.now();
      batch.sort((a, b) => a.seq - b.seq);
      for (const ev of batch) {
        if (ev.type === "permission.request") {
          const requestId = String(ev.data?.requestId || "");
          if (requestId && !handledRequests.has(requestId)) {
            handledRequests.add(requestId);
            clickLog.push(await clickPermission(api, sessionId, ev.data));
          }
        } else if (ev.type === "gate" && ev.data?.result) {
          latestGateTurnId = String(ev.data?.turnId || "");
        }
      }
    }
    if (latestGateTurnId) {
      let gateSeen = false;
      let endedSeen = false;
      for (const ev of events.values()) {
        if (ev.type === "gate" && String(ev.data?.turnId || "") === latestGateTurnId) gateSeen = true;
        if (ev.type === "turn.ended" && String(ev.data?.turnId || "") === latestGateTurnId) endedSeen = true;
      }
      if (gateSeen && endedSeen && Date.now() - lastActivityAt >= 1500) {
        settled = true;
        break;
      }
    }
    await sleep(100);
  }

  const timedOut = !settled;
  if (timedOut) {
    try {
      await api("POST", "/api/sessions/" + sessionId + "/cancel", {});
    } catch {
      // ignore cancel failure
    }
  }
  const allEvents = await fetchAllEvents(api, sessionId);
  for (const ev of allEvents) events.set(ev.seq, ev);
  const fullEvents = [...events.values()].sort((a, b) => a.seq - b.seq);
  const reply = fullEvents
    .filter((ev) => ev.type === "message.delta" && ev.data?.role === "agent" && ev.data?.text)
    .map((ev) => String(ev.data.text))
    .join("");
  const elapsed = Number(((performance.now() - started) / 1000).toFixed(1));
  return { initialTurnId, timedOut, clickLog, events: fullEvents, reply, elapsed, promptStartAt };
}

export async function runOneTask(task, opts) {
  const { suiteDir, repo, serverMain, tscPath } = opts;
  const { taskRoot, projectDir } = prepareTask(task, opts.workdir, suiteDir);
  const beforeSnapshot = snapshotTree(projectDir);
  const dataDir = path.join(taskRoot, "data");
  const vault = path.join(taskRoot, "vault");
  const noWeb = path.join(taskRoot, "no-web-build");
  const logTail = [];
  let daemon = null;
  let model = null;
  let provider = null;
  let chain = null;
  const env = { STOLOS_REPO: repo, STOLOS_TSC: tscPath };

  try {
    const port = await freePort();
    const base = "http://127.0.0.1:" + port;
    daemon = spawn(process.execPath, [serverMain], {
      cwd: repo,
      env: {
        ...process.env,
        ...env,
        FLEET_IDE_PORT: String(port),
        FLEET_IDE_DATA: dataDir,
        FLEET_IDE_FX: opts.fxPath,
        FLEET_IDE_VAULT: vault,
        FLEET_IDE_WEB: noWeb,
        FLEET_IDE_IDLE_MS: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [daemon.stdout, daemon.stderr]) {
      stream.on("data", (d) => {
        logTail.push(String(d).slice(0, 400));
        if (logTail.length > 20) logTail.shift();
      });
    }
    await waitHealthy(base, daemon, logTail);
    const api = createApi(base);
    const project = (await api("POST", "/api/projects", { path: projectDir })).project;
    const session = (await api("POST", "/api/sessions", { projectId: project.id })).session;
    const sessionId = session.id;
    chain = await runPromptChain({ api, sessionId, prompt: task.prompts[0], timeoutMs: task.timeoutMs || 300_000 });
    try {
      const page = await api("GET", "/api/sessions/" + sessionId);
      if (page?.session?.model) model = String(page.session.model);
      if (page?.session?.provider) provider = String(page.session.provider);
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

  const fullEvents = chain ? chain.events : [];
  const metrics = extractMetrics(task, fullEvents, chain ? chain.promptStartAt : Date.now());
  const verify = evaluateVerify(task.verify || {}, {
    projectDir,
    taskRoot,
    finalReply: chain ? chain.reply : "",
    beforeSnapshot,
    suiteDir,
    env,
  });
  return {
    id: task.id,
    name: task.name,
    category: task.category,
    seconds: chain && chain.timedOut ? chain.elapsed : metrics.seconds ?? (chain ? chain.elapsed : 0),
    timedOut: Boolean(chain && chain.timedOut),
    steps: metrics.steps,
    clicks: chain ? chain.clickLog.length : 0,
    clickDetails: chain ? chain.clickLog : [],
    proofState: chain && chain.timedOut ? "INCONCLUSIVE" : metrics.proofState,
    proofSummary: chain && chain.timedOut ? "Timed out before the turn chain settled." : metrics.proofSummary,
    proofSource: metrics.proofSource,
    firstTryPass: Boolean(!chain?.timedOut && metrics.firstTryPass && verify.done),
    repairs: metrics.repairs,
    repairTurns: metrics.repairTurns,
    baselineChecks: metrics.baselineChecks,
    failedChecks: metrics.failedChecks,
    checkRuns: metrics.checkRuns,
    reproducedBeforeFix: metrics.reproducedBeforeFix,
    workDone: verify.done,
    verifyFailures: verify.failures,
    model,
    provider,
  };
}
