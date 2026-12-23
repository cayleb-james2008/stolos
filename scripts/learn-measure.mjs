// Measure whether frozen learning makes Stolos better on unseen repeat work.
// Two arms, same jobs, same free model, nothing else differs: learning "on" has the rules learned from each
// family's early jobs, learning "off" has none. Later jobs are unseen, graded blind by hidden checks.
// Every finished run is graded and saved to the results file, so a stopped batch can carry on from it without
// repeating a run. Usage: node scripts/learn-measure.mjs [--runs 3] [--batch N] [--jobs id,id] [--family id,id]
//   [--out FILE] [--keep] [--timeout 600] [--families FILE]
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { bundled } from "../server/src/model-catalog.ts";
import { Learned } from "../server/src/practice/learned.ts";
import { START_WEIGHT } from "../server/src/practice/odds.ts";
import { gradeOne, summarize } from "./learn-grade.mjs";

const root = path.resolve(import.meta.dirname, "..");
const { values } = parseArgs({
  options: {
    runs: { type: "string", default: "3" },
    batch: { type: "string", default: "0" },
    jobs: { type: "string" },
    family: { type: "string" },
    out: { type: "string", default: "evals/learning/results.json" },
    keep: { type: "boolean", default: false },
    timeout: { type: "string", default: "600" },
    families: { type: "string", default: "evals/learning/families.json" },
  },
});

const spec = JSON.parse(fs.readFileSync(path.resolve(root, values.families), "utf8"));
const connection = "opencode-go";
const model = spec.model || bundled(connection).find((m) => m.free)?.id;
const modelInfo = bundled(connection).find((m) => m.id === model);
if (!model || !modelInfo?.free) fail("Only a free model may be used. " + String(model) + " is not marked free.");
const runsPerArm = Math.max(1, Number(values.runs) || 3);
const batchLimit = Math.max(0, Number(values.batch) || 0);
const timeoutMs = Math.max(30, Number(values.timeout) || 600) * 1000;
const jobFilter = values.jobs ? new Set(values.jobs.split(",").filter(Boolean)) : null;
const familyFilter = values.family ? new Set(values.family.split(",").filter(Boolean)) : null;
const outPath = path.resolve(root, values.out);

const families = spec.families.filter((f) => !familyFilter || familyFilter.has(f.id));
if (!families.length) fail("No families selected.");
const jobs = [];
for (const family of families) {
  for (const job of family.later) {
    if (!jobFilter || jobFilter.has(job.id)) jobs.push({ ...job, family });
  }
}
if (!jobs.length) fail("No later jobs selected.");
const laterJobsAvailable = spec.families.reduce((n, f) => n + f.later.length, 0);
const runKey = (r) => `${r.jobId}|${r.arm}|${r.rep}`;

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-learn-"));
const keyStore = process.env.STOLOS_KEY_STORE || path.join(os.homedir(), ".local/share/fleet-ide");
const appEntry = path.join(root, "server/src/main.ts");
const record = [];
let prior = null;
if (fs.existsSync(outPath)) {
  try {
    prior = JSON.parse(fs.readFileSync(outPath, "utf8"));
  } catch (err) {
    fail("Could not read results file " + outPath + ": " + String(err?.message ?? err));
  }
  const priorModel = prior?.summary?.model;
  if (priorModel && priorModel !== connection + "/" + model) {
    fail("Results file " + outPath + " is for " + priorModel + ", not " + connection + "/" + model + ".");
  }
  for (const r of Array.isArray(prior.runs) ? prior.runs : []) {
    // A limit or model change run did not finish; a record without checks was never graded. Neither is kept.
    if (!r || typeof r.jobId !== "string" || !r.arm) continue;
    if (r.limit || !Array.isArray(r.checks)) continue;
    record.push(r);
  }
}
const startedAt = prior?.startedAt ? Date.parse(prior.startedAt) || Date.now() : Date.now();
const done = new Set(record.map(runKey));
const plan = [];
for (let rep = 1; rep <= runsPerArm; rep++) {
  for (const job of jobs) {
    for (const arm of ["off", "on"]) {
      const item = { job, arm, rep };
      if (!done.has(runKey({ jobId: job.id, arm, rep }))) plan.push(item);
    }
  }
}
const plannedTotal = jobs.length * runsPerArm * 2;
let stopped = false;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function freePort() {
  return new Promise((donePort, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => donePort(port));
    });
  });
}

async function api(port, url, body, timeout = 120_000) {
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

function seedRunDir(runRoot, family, arm) {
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
  if (arm === "on") {
    const learned = new Learned(data);
    const seen = new Set();
    for (const early of family.early) {
      if (seen.has(early.rule)) continue;
      seen.add(early.rule);
      const now = Date.now();
      learned.add({
        id: "rule_" + family.id + "_" + (seen.size - 1),
        text: early.rule,
        projectId: "p_" + family.id,
        from: { projectId: "p_" + family.id, sessionId: "early_" + early.id, title: early.id, asked: early.prompt, said: early.correction },
        right: { with: [2, 2], without: [0, 2] },
        at: now,
        model,
        weight: START_WEIGHT,
        usedAt: now,
      });
    }
  }
  return { projectDir, data, vault };
}

async function runOne({ family, job, arm, rep }) {
  const token = crypto.randomBytes(4).toString("hex");
  const runRoot = path.join(tempRoot, "runs", token);
  const { projectDir, data, vault } = seedRunDir(runRoot, family, arm);
  const port = await freePort();
  const app = spawn(process.execPath, [appEntry], {
    env: {
      ...process.env,
      FLEET_IDE_KEY_STORE: keyStore,
      FLEET_IDE_PORT: String(port),
      FLEET_IDE_DATA: data,
      FLEET_IDE_VAULT: vault,
      FLEET_IDE_PRACTICE_MS: "86400000",
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let appErr = "";
  app.stderr.on("data", (chunk) => (appErr = (appErr + String(chunk)).slice(-4000)));
  const base = { jobId: job.id, familyId: family.id, arm, rep };
  try {
    for (let i = 0; ; i++) {
      try {
        await api(port, "/api/health", undefined, 2000);
        break;
      } catch (err) {
        if (i > 150 || app.exitCode !== null) throw new Error("app did not start: " + appErr.slice(-500));
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    const { session } = await api(port, "/api/sessions", { projectId: "p_" + family.id });
    const started = Date.now();
    await api(port, "/api/sessions/" + session.id + "/prompt", { text: job.prompt }, 120_000);
    let events = [];
    for (;;) {
      if (Date.now() - started > timeoutMs || app.exitCode !== null) {
        await api(port, "/api/sessions/" + session.id + "/cancel", {}, 10_000).catch(() => {});
        throw new Error(app.exitCode !== null ? "app exited: " + appErr.slice(-400) : "job timed out after " + Math.round(timeoutMs / 1000) + "s");
      }
      events = (await api(port, "/api/sessions/" + session.id, undefined, 15_000)).events ?? [];
      if (events.some((e) => e.type === "turn.ended")) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const seconds = (Date.now() - started) / 1000;
    const result = events.findLast((e) => e.type === "result")?.data ?? {};
    const notices = events.filter((e) => e.type === "notice").map((e) => String(e.data?.text ?? ""));
    const used = (await api(port, "/api/sessions/" + session.id, undefined, 15_000)).session ?? session;
    const out = {
      ...base,
      seconds: +seconds.toFixed(1),
      word: String(result.word ?? ""),
      line: String(result.line ?? result.reason ?? ""),
      limit: Boolean(result.limit),
      model: String(used.model ?? ""),
      connection: String(used.connection ?? ""),
      notices,
      runRoot,
      projectDir,
    };
    if (out.limit) {
      out.error = "free model limit reached";
    } else if (out.model !== model || out.connection !== connection) {
      out.error = "model changed to " + out.connection + "/" + out.model;
    }
    return out;
  } catch (err) {
    return { ...base, seconds: 0, word: "", line: "", limit: false, error: String(err?.message ?? err), notices: [], runRoot, projectDir };
  } finally {
    app.kill("SIGTERM");
    await Promise.race([new Promise((doneApp) => app.once("exit", doneApp)), new Promise((doneApp) => setTimeout(doneApp, 3000))]);
    if (app.exitCode === null) app.kill("SIGKILL");
  }
}

function writeReport() {
  const pending = Math.max(0, plannedTotal - record.length);
  const summary = {
    model: connection + "/" + model,
    runsPerArm,
    ...summarize(record, model, laterJobsAvailable),
    plannedRuns: plannedTotal,
    pendingRuns: pending,
    complete: pending === 0,
    stopped,
    wallSeconds: +((Date.now() - startedAt) / 1000).toFixed(1),
  };
  const report = {
    startedAt: new Date(startedAt).toISOString(),
    updatedAt: new Date().toISOString(),
    summary,
    runs: record,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath + ".tmp", JSON.stringify(report, null, 2));
  fs.renameSync(outPath + ".tmp", outPath);
  return summary;
}

try {
  const todo = batchLimit ? plan.slice(0, batchLimit) : plan;
  console.log(
    `learning test: model ${connection}/${model}, ${jobs.length} later jobs, ${runsPerArm} run(s) per arm, 2 arms (${plannedTotal} runs total, ${record.length} already saved, ${plan.length} to do)`,
  );
  if (todo.length) console.log(`this batch: ${todo.length} run(s)${batchLimit ? " (limit " + batchLimit + ")" : ""}`);
  let newlyDone = 0;
  for (const item of todo) {
    if (stopped) break;
    const result = await runOne({ family: item.job.family, job: item.job, arm: item.arm, rep: item.rep });
    if (result.limit || /^model changed to /.test(result.error ?? "")) {
      stopped = true;
      console.log(`  rep ${item.rep} ${item.job.id} ${item.arm}: STOPPED ${result.error}`);
      break;
    }
    gradeOne(root, result, item.job, tempRoot);
    delete result.runRoot;
    delete result.projectDir;
    record.push(result);
    newlyDone++;
    writeReport();
    console.log(
      `  rep ${item.rep} ${item.job.id} ${item.arm}: ${result.error ? "ERROR " + result.error : result.word + " " + result.seconds + "s"} (${result.passed}/${result.total} checks)`,
    );
  }
  const summary = writeReport();
  const left = Math.max(0, plannedTotal - record.length);
  console.log("\nSUMMARY");
  console.log(JSON.stringify(summary, null, 2));
  console.log("\nPER RUN (this batch)");
  for (const r of record.slice(record.length - newlyDone)) {
    console.log(
      `${r.jobId} ${r.arm} rep${r.rep}: ${r.right ? "RIGHT" : "NOT RIGHT"} ${r.passed ?? 0}/${r.total ?? 0} checks, corrections ${r.corrections ?? "-"}, ${r.seconds}s${r.error ? " ERROR " + r.error : ""}`,
    );
  }
  console.log("\nWrote " + outPath);
  if (stopped) {
    console.log("\nStopped early: " + (record.some((r) => r.limit) ? "the free model limit ran out" : "the model changed or the free model limit ran out") + ". " + left + " run(s) are left. Run the same command again later to carry on.");
    process.exitCode = 2;
  } else if (left > 0) {
    console.log("\nBatch done. " + left + " run(s) are left. Run the same command again to carry on.");
    process.exitCode = 4;
  }
} finally {
  if (!values.keep) fs.rmSync(tempRoot, { recursive: true, force: true });
  else console.log("Kept temporary files in " + tempRoot);
}
