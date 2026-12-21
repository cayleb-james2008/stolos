import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { isCheckCommand } from "./shell.ts";
import type { DoneContract, FleetEvent, GateResult, ReceiptCheck } from "./types.ts";

export type CheckSource = "contract" | "session" | "project";
export type CheckInfo = { available: boolean; commands: string[]; sources: CheckSource[]; message?: string };
export type CheckRun = { exitCode: number | null; output: string; timedOut: boolean };

export const NO_CHECK_MESSAGE = "No check command was found for this project.";

function scriptCommand(pm: string, script: string): string {
  if (script === "test") return pm + " test";
  return pm + " run " + script;
}

function packageManager(dir: string): string {
  if (fs.existsSync(path.join(dir, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(dir, "yarn.lock"))) return "yarn";
  if (fs.existsSync(path.join(dir, "bun.lock")) || fs.existsSync(path.join(dir, "bun.lockb"))) return "bun";
  return "npm";
}

function detectFromPackageJson(dir: string): string | null {
  const file = path.join(dir, "package.json");
  let scripts: Record<string, unknown>;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const raw = (parsed as { scripts?: unknown }).scripts;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    scripts = raw as Record<string, unknown>;
  } catch {
    return null;
  }
  const pm = packageManager(dir);
  for (const name of ["test", "typecheck", "lint", "check", "build"]) {
    if (typeof scripts[name] === "string" && String(scripts[name]).trim()) {
      const command = scriptCommand(pm, name);
      if (isCheckCommand(command)) return command;
    }
  }
  return null;
}

function hasNodeTestFile(dir: string, depth = 0): boolean {
  if (depth > 3) return false;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist" || entry.name === "build") continue;
    if (entry.isDirectory()) {
      if (hasNodeTestFile(path.join(dir, entry.name), depth + 1)) return true;
      continue;
    }
    if (/\.(test|spec)\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name)) return true;
  }
  return false;
}

/** Detect one default check command for a project without running anything. */
export function detectDefaultCheck(projectPath: string): string | null {
  if (!projectPath) return null;
  let st: fs.Stats;
  try {
    st = fs.statSync(projectPath);
  } catch {
    return null;
  }
  if (!st.isDirectory()) return null;
  const fromPkg = detectFromPackageJson(projectPath);
  if (fromPkg) return fromPkg;
  if (fs.existsSync(path.join(projectPath, "Cargo.toml"))) return "cargo test";
  if (fs.existsSync(path.join(projectPath, "go.mod"))) return "go test ./...";
  if (
    fs.existsSync(path.join(projectPath, "pytest.ini")) ||
    fs.existsSync(path.join(projectPath, "pyproject.toml")) ||
    fs.existsSync(path.join(projectPath, "tox.ini"))
  ) {
    if (isCheckCommand("pytest")) return "pytest";
  }
  if (hasNodeTestFile(projectPath) && isCheckCommand("node --test")) return "node --test";
  return null;
}

/** Check commands from every gate in the session, newest first, excluding one turn when asked. */
export function sessionCheckCommandsFromEvents(events: FleetEvent[], excludeTurnId?: string): string[] {
  const out: string[] = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (ev.type !== "gate") continue;
    if (excludeTurnId && ev.data?.turnId === excludeTurnId) continue;
    const gate = ev.data?.result as GateResult | undefined;
    const checks = Array.isArray(gate?.checks) ? gate!.checks : [];
    for (let j = checks.length - 1; j >= 0; j--) {
      const command = String(checks[j].command || "").trim();
      if (command && !out.includes(command) && isCheckCommand(command)) out.push(command);
    }
  }
  return out;
}

/** Contract check commands first; then session-known checks; otherwise the project's detected default check. */
export function checkCommandsForGate(gate: GateResult, projectPath: string, knownCommands: string[] = []): CheckInfo {
  const commands: string[] = [];
  const sources: CheckSource[] = [];
  const contract = gate.done_contract;
  if (contract) {
    for (const criterion of contract.criteria) {
      if (criterion.evidence.kind !== "check") continue;
      const command = criterion.evidence.command.trim();
      if (!command || commands.includes(command)) continue;
      commands.push(command);
      sources.push("contract");
    }
  }
  if (commands.length) return { available: true, commands, sources };
  const detected = detectDefaultCheck(projectPath);
  if (detected) return { available: true, commands: [detected], sources: ["project"] };
  for (const raw of knownCommands) {
    const command = String(raw || "").trim();
    if (!command || commands.includes(command) || !isCheckCommand(command)) continue;
    commands.push(command);
    sources.push("session");
  }
  if (commands.length) return { available: true, commands, sources };
  return { available: false, commands: [], sources: [], message: NO_CHECK_MESSAGE };
}

export function receiptHead(receiptText: string): { turnId: string; startedAt: string; endedAt: string; stopReason: string } {
  const lines = String(receiptText || "").split("\n");
  const field = (key: string): string => {
    const line = lines.find((l) => l.startsWith(key + " "));
    return line ? line.slice(key.length + 1).trim() : "";
  };
  return {
    turnId: field("turn") || "-",
    startedAt: field("started_at") || "0",
    endedAt: field("ended_at") || "0",
    stopReason: field("stop") || "end_turn",
  };
}

export function updatedContract(contract: DoneContract | undefined, newChecks: ReceiptCheck[]): DoneContract | undefined {
  if (!contract) return undefined;
  const copy = structuredClone(contract);
  for (const criterion of copy.criteria) {
    if (criterion.evidence.kind !== "check") continue;
    const wanted = criterion.evidence.command.trim();
    let found: ReceiptCheck | null = null;
    for (const check of newChecks) {
      if (check.command.trim() !== wanted) continue;
      if (!found || check.at >= found.at) found = check;
    }
    if (!found) continue;
    criterion.result = {
      state: found.passed ? "pass" : "fail",
      exitCode: found.exitCode,
      at: found.at,
      ...(found.eventSeq !== undefined ? { eventSeq: found.eventSeq } : {}),
    };
  }
  return copy;
}

/** Run one check command in the project folder with a bounded timeout and bounded output. */
export function runCheckCommand(projectPath: string, command: string, timeoutMs = 120_000): Promise<CheckRun> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn("sh", ["-c", command], {
        cwd: projectPath,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      resolve({ exitCode: null, output: String((err as Error)?.message || err), timedOut: false });
      return;
    }
    const cap = 64 * 1024;
    let output = "";
    let timedOut = false;
    let settled = false;
    const append = (chunk: Buffer | string) => {
      output += String(chunk);
      if (output.length > cap) output = output.slice(output.length - cap);
    };
    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, output, timedOut });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, 500).unref?.();
    }, timeoutMs);
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);
    child.on("error", (err) => {
      append(String((err as Error)?.message || err));
      finish(null);
    });
    child.on("close", (code) => {
      finish(timedOut || typeof code !== "number" ? null : code);
    });
  });
}
