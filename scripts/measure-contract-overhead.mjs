#!/usr/bin/env node
// Measures the B38 done-contract overhead on the seeded eval set.
// Time = added engine work per contract turn (parse + baseline capture + finalize + receipt lines),
// compared with a typical seeded fake-fx edit turn measured end-to-end. Tokens are a stated
// ~4-chars/token estimate of the exact method-prompt delta plus seeded contract block output.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { Store } from "../server/src/store.ts";
import { Engine } from "../server/src/engine.ts";
import { FLEET_METHOD_KERNEL } from "../server/src/method.ts";
import { scanAgentContract, captureContractBaseline, finalizeContract } from "../server/src/done-contract.ts";
import { formatReceipt } from "../server/src/gate.ts";

const root = path.resolve(import.meta.dirname, "..");
const fakeFx = path.join(root, "server", "test", "fixtures", "fake-fx.mjs");
const tasks = JSON.parse(
  fs.readFileSync(path.join(root, "server", "test", "fixtures", "done-contract-evals.json"), "utf8"),
);

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function makeTurn(task, baselineCheck) {
  const checks = baselineCheck ? [baselineCheck] : [];
  return {
    id: "turn_measure",
    startedAt: 1,
    userRequest: task.prompt,
    edits: [],
    checks,
    done: false,
    sessionId: "ses_measure",
    contractBuffers: new Map(),
  };
}

function fillTurn(task, turn) {
  const command = task.id === "deliberate-no-op-regression" ? "test -f same.txt" : "test -f ready.txt";
  if (task.id === "deliberate-no-op-regression") return;
  turn.edits.push({ path: task.id === "verified-edit" ? "ready.txt" : "report.txt", at: 100, toolCallId: "write", kind: "edit" });
  if (task.id === "bad-patch-generic-pass") {
    turn.checks.push({ command: "node --test", exitCode: 0, passed: true, at: 105 });
    turn.checks.push({ command, exitCode: 1, passed: false, at: 110 });
  } else if (task.id === "missing-baseline") {
    turn.checks.push({ command, exitCode: 0, passed: true, at: 110 });
  } else if (task.id === "unmapped-criterion") {
    turn.checks.push({ command: "node --test", exitCode: 0, passed: true, at: 105 });
  } else {
    turn.checks.push({ command, exitCode: 0, passed: true, at: 110 });
  }
}

async function measureTypicalEditTurn() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-overhead-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: fakeFx });
  const project = store.addProject(projectDir);
  try {
    const { session } = await engine.createSession(project.id);
    const times = [];
    for (let i = 0; i < 5; i++) {
      try {
        fs.unlinkSync(path.join(projectDir, "hello.txt"));
      } catch {
        // first run has no hello.txt
      }
      let turnId = "";
      const gate = new Promise((resolve) => {
        const off = engine.subscribe((ev) => {
          if (ev.type === "permission.request") {
            void engine.resolvePermission(session.id, String(ev.data.requestId), "allow_once");
          }
          if (ev.type === "gate" && ev.data?.turnId === turnId) {
            off();
            resolve(ev);
          }
        });
      });
      const start = performance.now();
      turnId = (await engine.prompt(session.id, "write hello and check it")).turnId;
      await gate;
      times.push(performance.now() - start);
    }
    return median(times);
  } finally {
    engine.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function measureContractOverhead() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-contract-overhead-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const contractTasks = tasks.filter((t) => t.contractBlock);
  const addedSamples = [];
  try {
    for (let round = 0; round < 60; round++) {
      for (const task of contractTasks) {
        const command = task.id === "deliberate-no-op-regression" ? "test -f same.txt" : "test -f ready.txt";
        const baseline =
          task.id === "missing-baseline"
            ? null
            : task.id === "deliberate-no-op-regression"
              ? { command, exitCode: 0, passed: true, at: 90 }
              : { command, exitCode: 1, passed: false, at: 90 };
        const turn = makeTurn(task, baseline);
        const start = performance.now();
        scanAgentContract(turn, "m", task.contractBlock);
        captureContractBaseline(projectDir, turn, 95);
        fillTurn(task, turn);
        const contract = finalizeContract(projectDir, turn, 200);
        formatReceipt(turn.id, 1, 200, "end_turn", turn.edits, turn.checks, contract);
        const total = performance.now() - start;
        const legacyStart = performance.now();
        formatReceipt(turn.id, 1, 200, "end_turn", turn.edits, turn.checks);
        const legacy = performance.now() - legacyStart;
        if (round >= 5) addedSamples.push(Math.max(0, total - legacy));
      }
    }
    const addedMs = median(addedSamples);
    const typicalTurnMs = await measureTypicalEditTurn();
    const methodLine =
      FLEET_METHOD_KERNEL.split("\n").find((line) => line.startsWith("- Before the first edit on a non-trivial edit task")) || "";
    const promptDeltaChars = methodLine.length + 1;
    const avgContractChars = contractTasks.reduce((sum, t) => sum + t.contractBlock.length, 0) / contractTasks.length;
    const tokensPerTurnEstimate = {
      methodPromptTokens: Number((promptDeltaChars / 4).toFixed(1)),
      contractOutputTokens: Number((avgContractChars / 4).toFixed(1)),
      total: Number(((promptDeltaChars + avgContractChars) / 4).toFixed(1)),
    };
    const addedPct = Number(((addedMs / typicalTurnMs) * 100).toFixed(2));
    const overLimit = addedPct > 20;
    return {
      seededTurns: tasks.length,
      contractTurns: contractTasks.length,
      addedEngineMsPerTurn: Number(addedMs.toFixed(3)),
      typicalEditTurnMs: Number(typicalTurnMs.toFixed(1)),
      addedPctOfTypicalEditTurn: addedPct,
      over20Pct: overLimit,
      tokenMethod: "exact prompt/block characters divided by 4 (~4 chars/token estimate; fake fx has fixed usage)",
      promptDeltaChars,
      averageContractBlockChars: Number(avgContractChars.toFixed(1)),
      tokensPerTurnEstimate,
      ...(overLimit
        ? {
            warning:
              "Added time is above 20% on a typical seeded edit turn. Smallest fix: shorten the done-contract instruction and capture artifact baselines only for artifact criteria.",
          }
        : {}),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const report = await measureContractOverhead();
  console.log(JSON.stringify(report, null, 2));
  if (report.over20Pct) {
    console.error(report.warning);
    process.exitCode = 1;
  }
}
