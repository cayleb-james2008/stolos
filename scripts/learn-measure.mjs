// Measure whether learning makes Stolos better on unseen repeat work.
// Two arms, same jobs, same free model, nothing else differs: learning "on" has learned rules, learning "off"
// has none. Frozen lessons (default) seed the early rules directly; own lessons (--learn own) start empty and
// let the app's own practice extract and prove them from each family's early jobs first.
// Every finished run is graded and saved to the results file, so a stopped batch can carry on from it without
// repeating a run. Usage: node scripts/learn-measure.mjs [--learn frozen|own] [--runs 3] [--batch N]
//   [--jobs id,id] [--family id,id] [--out FILE] [--keep] [--timeout 600] [--learn-timeout 7200] [--families FILE]
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { bundled } from "../server/src/model-catalog.ts";
import { Learned } from "../server/src/practice/learned.ts";
import { START_WEIGHT } from "../server/src/practice/odds.ts";
import { api, freePort, seedBase, startApp } from "./learn-app.mjs";
import { learnFamily } from "./learn-own.mjs";
import { gradeOne, summarize } from "./learn-grade.mjs";

const root = path.resolve(import.meta.dirname, "..");
const { values } = parseArgs({
  options: {
    learn: { type: "string", default: "frozen" },
    runs: { type: "string", default: "3" },
    batch: { type: "string", default: "0" },
    jobs: { type: "string" },
    family: { type: "string" },
    out: { type: "string" },
    keep: { type: "boolean", default: false },
    timeout: { type: "string", default: "600" },
    "learn-timeout": { type: "string", default: "7200" },
    families: { type: "string", default: "evals/learning/families.json" },
  },
});

const lessonsMode = String(values.learn);
if (lessonsMode !== "frozen" && lessonsMode !== "own") fail("--learn must be frozen or own.");
const spec = JSON.parse(fs.readFileSync(path.resolve(root, values.families), "utf8"));
const connection = "opencode-go";
const model = spec.model || bundled(connection).find((m) => m.free)?.id;
const modelInfo = bundled(connection).find((m) => m.id === model);
if (!model || !modelInfo?.free) fail("Only a free model may be used. " + String(model) + " is not marked free.");
const isFreeOf = (conn, id) => (conn === "opencode-go" || conn === "openrouter")
  && Boolean(bundled(conn).find((m) => m.id === id)?.free || id.endsWith(":free") || /(-|:)free$/.test(id));
const runsPerArm = Math.max(1, Number(values.runs) || 3);
const batchLimit = Math.max(0, Number(values.batch) || 0);
const timeoutMs = Math.max(30, Number(values.timeout) || 600) * 1000;
const learnTimeoutMs = Math.max(60, Number(values["learn-timeout"]) || 7200) * 1000;
const jobFilter = values.jobs ? new Set(values.jobs.split(",").filter(Boolean)) : null;
const familyFilter = values.family ? new Set(values.family.split(",").filter(Boolean)) : null;
const outPath = path.resolve(root, values.out || (lessonsMode === "own" ? "evals/learning/results-own.json" : "evals/learning/results.json"));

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
const ownWorkRoot = path.join(os.tmpdir(), "stolos-learn-own", crypto.createHash("sha1").update(outPath).digest("hex").slice(0, 12));
const record = [];
const learning = {};
let stopped = false;
let stoppedReason = "";
let prior = null;
if (fs.existsSync(outPath)) {
  try {
    prior = JSON.parse(fs.readFileSync(outPath, "utf8"));
  } catch (err) {
    fail("Could not read results file " + outPath + ": " + String(err?.message ?? err));
  }
  const priorMode = prior?.summary?.lessons ?? "frozen";
  if (priorMode !== lessonsMode) {
    fail("Results file " + outPath + " was made with " + priorMode + " lessons, not " + lessonsMode + ".");
  }
  for (const r of Array.isArray(prior.runs) ? prior.runs : []) {
    // A limit or model change run did not finish; a record without checks was never graded. Neither is kept.
    if (!r || typeof r.jobId !== "string" || !r.arm) continue;
    if (r.limit || !Array.isArray(r.checks)) continue;
    record.push(r);
  }
  if (lessonsMode === "own" && prior?.learning && typeof prior.learning === "object") {
    for (const [id, value] of Object.entries(prior.learning)) {
      if (value && Array.isArray(value.rules)) learning[id] = value;
    }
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

function fail(message) {
  console.error(message);
  process.exit(1);
}

function seedRunDir(runRoot, family, arm, ownLessons) {
  const { projectDir, data, vault } = seedBase(runRoot, root, family, connection, model);
  if (arm === "on") {
    const learned = new Learned(data);
    if (lessonsMode === "frozen") {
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
    } else {
      for (const rule of ownLessons?.rules ?? []) learned.add(structuredClone(rule));
      for (const [rel, content] of Object.entries(ownLessons?.forms ?? {})) {
        if (!rel || path.isAbsolute(rel) || rel.includes("..")) continue;
        const dest = path.resolve(projectDir, rel);
        if (!dest.startsWith(projectDir + path.sep)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, String(content));
        if (rel.endsWith(".sh")) fs.chmodSync(dest, 0o755);
      }
    }
  }
  return { projectDir, data, vault };
}

async function runOne({ family, job, arm, rep, ownLessons }) {
  const token = crypto.randomBytes(4).toString("hex");
  const runRoot = path.join(tempRoot, "runs", token);
  const { projectDir, data, vault } = seedRunDir(runRoot, family, arm, ownLessons);
  const port = await freePort();
  const base = { jobId: job.id, familyId: family.id, arm, rep };
  let app = null;
  let sessionId = null;
  let usedModel = model;
  let usedConnection = connection;
  try {
    app = await startApp({ root, keyStore, data, vault, port, practiceMs: 86400000 });
    const { session } = await api(port, "/api/sessions", { projectId: "p_" + family.id });
    sessionId = session.id;
    const started = Date.now();
    await api(port, "/api/sessions/" + session.id + "/prompt", { text: job.prompt }, 120_000);
    let events = [];
    for (;;) {
      if (Date.now() - started > timeoutMs || app.exitCode !== null) {
        await api(port, "/api/sessions/" + session.id + "/cancel", {}, 10_000).catch(() => {});
        throw new Error(app.exitCode !== null ? "app exited: " + app.stderr.slice(-400) : "job timed out after " + Math.round(timeoutMs / 1000) + "s");
      }
      events = (await api(port, "/api/sessions/" + session.id, undefined, 15_000)).events ?? [];
      if (events.some((e) => e.type === "turn.ended")) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const seconds = (Date.now() - started) / 1000;
    const result = events.findLast((e) => e.type === "result")?.data ?? {};
    const notices = events.filter((e) => e.type === "notice").map((e) => String(e.data?.text ?? ""));
    const used = (await api(port, "/api/sessions/" + session.id, undefined, 15_000)).session ?? session;
    usedModel = String(used.model ?? "");
    usedConnection = String(used.connection ?? "");
    const out = {
      ...base,
      seconds: +seconds.toFixed(1),
      word: String(result.word ?? ""),
      line: String(result.line ?? result.reason ?? ""),
      limit: Boolean(result.limit),
      model: usedModel,
      connection: usedConnection,
      notices,
      runRoot,
      projectDir,
    };
    if (out.limit) {
      out.error = "free model limit reached";
    } else if (out.word === "STOPPED" || /deprecated/i.test(out.line)) {
      out.error = "free model stopped: " + (out.line || out.word);
    } else if (!isFreeOf(out.connection, out.model)) {
      out.error = "model changed to a paid model: " + out.connection + "/" + out.model;
    }
    return out;
  } catch (err) {
    if (app && sessionId) {
      try {
        const used = (await api(port, "/api/sessions/" + sessionId, undefined, 5000)).session;
        if (used?.model) {
          usedModel = String(used.model);
          usedConnection = String(used.connection ?? usedConnection);
        }
      } catch { /* keep the model the run was seeded with */ }
    }
    return { ...base, model: usedModel, connection: usedConnection, seconds: 0, word: "", line: "", limit: false, error: String(err?.message ?? err), notices: [], runRoot, projectDir };
  } finally {
    if (app) await app.stop();
  }
}

function writeReport() {
  const pending = Math.max(0, plannedTotal - record.length);
  const summary = {
    runsPerArm,
    lessons: lessonsMode,
    ...summarize(record, laterJobsAvailable),
    plannedRuns: plannedTotal,
    pendingRuns: pending,
    complete: pending === 0,
    stopped,
    ...(stopped && stoppedReason ? { stoppedReason } : {}),
    wallSeconds: +((Date.now() - startedAt) / 1000).toFixed(1),
  };
  const report = {
    startedAt: new Date(startedAt).toISOString(),
    updatedAt: new Date().toISOString(),
    summary,
    ...(lessonsMode === "own" ? { learning } : {}),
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
    `learning test (${lessonsMode} lessons): model ${connection}/${model}, ${jobs.length} later jobs, ${runsPerArm} run(s) per arm, 2 arms (${plannedTotal} runs total, ${record.length} already saved, ${plan.length} to do)`,
  );
  if (todo.length) console.log(`this batch: ${todo.length} run(s)${batchLimit ? " (limit " + batchLimit + ")" : ""}`);
  let newlyDone = 0;
  for (const item of todo) {
    if (stopped) break;
    const family = item.job.family;
    if (lessonsMode === "own" && item.arm === "on" && !learning[family.id]) {
      console.log(`  learning ${family.id} from its early jobs (no frozen lessons)`);
      const got = await learnFamily({ root, family, connection, model, keyStore, workRoot: ownWorkRoot, timeoutMs: learnTimeoutMs, log: console.log });
      if (got.stopped) {
        stopped = true;
        stoppedReason = got.reason;
        console.log(`  learning ${family.id}: STOPPED ${got.reason}`);
        break;
      }
      learning[family.id] = got;
      writeReport();
      const texts = got.rules.map((r) => r.text);
      console.log(`  learning ${family.id}: kept ${texts.length} lesson(s)${texts.length ? ": " + texts.join(" | ") : ""}`);
    }
    const result = await runOne({ family, job: item.job, arm: item.arm, rep: item.rep, ownLessons: learning[family.id] });
    if (result.limit || result.word === "STOPPED" || /^(free model stopped|model changed to) /.test(result.error ?? "")) {
      stopped = true;
      stoppedReason = result.error || "free model stopped";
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
    console.log("\nStopped early: " + (stoppedReason || "the model changed or the free model limit ran out") + ". " + left + " run(s) are left. Run the same command again later to carry on.");
    process.exitCode = 2;
  } else if (left > 0) {
    console.log("\nBatch done. " + left + " run(s) are left. Run the same command again to carry on.");
    process.exitCode = 4;
  }
} finally {
  if (!values.keep) fs.rmSync(tempRoot, { recursive: true, force: true });
  else console.log("Kept temporary files in " + tempRoot);
}
