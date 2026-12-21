#!/usr/bin/env node
// Hard use suite: drives six harder owner-shaped tasks through an isolated Stolos daemon
// with a real `fx` model. For each task it copies a clean scratch project, sends the prompt,
// answers approval cards the way the owner does, waits for the whole autonomy chain (including
// automatic repair turns), then checks the result independently of the proof gate.
//
// Usage:
//   node scripts/use-suite-hard/run.mjs [--mode real] [--task id ...] [--out file]
//                                     [--workdir dir] [--keep] [--json]
//
// The suite never reads, prints or stores provider keys; fx owns its own login.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { isFxReady, resolveFxPath } from "../../server/src/engine-fx.ts";
import { tasks } from "./tasks.mjs";
import { runOneTask } from "./task-runner.mjs";

const suiteDir = import.meta.dirname;
const repo = path.resolve(suiteDir, "../..");
const serverMain = path.join(repo, "server", "src", "main.ts");
const tscPath = path.join(repo, "web", "node_modules", ".bin", "tsc");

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
      console.log("Usage: node scripts/use-suite-hard/run.mjs [--mode real] [--task id ...] [--out file] [--workdir dir] [--keep] [--json]");
      process.exit(0);
    } else {
      throw new Error("Unknown argument: " + arg);
    }
  }
  if (out.mode !== "real") throw new Error("The hard suite runs real fx only (--mode real); no fake baseline is allowed.");
  return out;
}

function cell(value) {
  return String(value).replace(/\|/g, "\\|");
}

function markdownTable(results) {
  const lines = [
    "| Task | Name | Time (s) | Steps | Clicks | Proof state | First-try pass | Repairs | Work done |",
    "| --- | --- | ---: | ---: | ---: | --- | --- | ---: | --- |",
  ];
  for (const r of results) {
    lines.push(
      "| " +
        [
          r.id,
          cell(r.name),
          r.seconds,
          r.steps,
          r.clicks,
          r.proofState,
          r.firstTryPass ? "yes" : "no",
          r.repairs,
          r.workDone ? "yes" : "no",
        ].join(" | ") +
        " |",
    );
  }
  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const selected = args.taskIds.length ? tasks.filter((t) => args.taskIds.includes(t.id)) : tasks;
  if (args.taskIds.length && selected.length !== args.taskIds.length) {
    const missing = args.taskIds.filter((id) => !selected.some((t) => t.id === id));
    throw new Error("Unknown task id: " + missing.join(", "));
  }
  const fxPath = process.env.FLEET_IDE_FX || resolveFxPath();
  if (!isFxReady(fxPath)) {
    throw new Error("fx is not available or not executable (" + fxPath + "). Install fx and log in first.");
  }
  const fxVersionResult = spawnSync(fxPath, ["--version"], { encoding: "utf8", timeout: 5000 });
  const fxVersion = String(fxVersionResult.stdout || fxVersionResult.stderr || "").trim().split(/\r?\n/)[0] || "unknown";

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const scratchBase = path.join(os.homedir(), "Work", "scratch");
  fs.mkdirSync(scratchBase, { recursive: true });
  const workdir = args.workdir
    ? path.resolve(args.workdir)
    : fs.mkdtempSync(path.join(scratchBase, "use-suite-hard-" + stamp.slice(0, 15) + "-"));
  fs.mkdirSync(workdir, { recursive: true });
  const outPath = args.out ? path.resolve(args.out) : path.join(scratchBase, "use-suite-hard-report-" + stamp + ".json");

  const report = {
    suite: "stolos-use-suite-hard",
    mode: args.mode,
    startedAt: new Date().toISOString(),
    fxVersion,
    fxPath,
    workdir,
    results: [],
  };

  console.log("Stolos hard use suite (" + args.mode + ") fx " + fxVersion + " on " + selected.length + " task(s)");
  for (const task of selected) {
    process.stdout.write("- " + task.id + " " + task.name + " ... ");
    const started = performance.now();
    let result;
    try {
      result = await runOneTask(task, { workdir, fxPath, suiteDir, repo, serverMain, tscPath });
    } catch (err) {
      result = {
        id: task.id,
        name: task.name,
        category: task.category,
        seconds: Number(((performance.now() - started) / 1000).toFixed(1)),
        timedOut: false,
        steps: 0,
        clicks: 0,
        clickDetails: [],
        proofState: "INCONCLUSIVE",
        proofSummary: "Suite error: " + String((err && err.message) || err),
        firstTryPass: false,
        repairs: 0,
        repairTurns: 0,
        baselineChecks: 0,
        failedChecks: 0,
        checkRuns: [],
        reproducedBeforeFix: false,
        workDone: false,
        verifyFailures: ["suite error"],
      };
    }
    report.results.push(result);
    console.log(
      result.seconds +
        "s, " +
        result.steps +
        " step(s), " +
        result.clicks +
        " click(s), " +
        result.proofState +
        ", first-try " +
        (result.firstTryPass ? "yes" : "no") +
        ", repairs " +
        result.repairs +
        ", work " +
        (result.workDone ? "done" : "NOT done"),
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
    (r) =>
      !r.workDone ||
      r.timedOut ||
      r.proofState === "FAILED" ||
      r.proofState === "INCONCLUSIVE" ||
      r.proofState === "CHECK_FAILED" ||
      r.proofState === "NOT VERIFIED",
  );
  process.exitCode = failed ? 1 : 0;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  await main();
}

export { markdownTable };
