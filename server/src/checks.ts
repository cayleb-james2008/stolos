// Which commands are checks, what a project's check is, how to run one and read its output.
// This only decides what to show and re-run. What a command may touch is decided by the box.
import { spawn } from "node:child_process";
import { boxCommand, guardGit, prepareBox, type BoxSpec } from "./box.ts";
import { NoThrowaway } from "./box-view.ts";
import { summarize } from "./check-output.ts";

export { bareCheck, looksLikeCheck } from "./check-words.ts";
export { projectCheck, projectChecks, verifyChecks } from "./check-project.ts";
export { summarize };

export type CheckRun = {
  command: string;
  exit: number | null;
  seconds: number;
  timedOut: boolean;
  /** The check itself is not there (no such program, script or runner), so nothing was checked. */
  missing: boolean;
  tail: string;
  /** All it printed, without colours: a list of failures cut off at the end reads as other failures. */
  output: string;
  summary: ReturnType<typeof summarize>;
};

const TAIL_BYTES = 8 * 1024;
/** A longer output keeps its end. */
const MAX_OUTPUT = 4 * 1024 * 1024;
const NOT_THERE = /No module named|command not found|Missing script:|could not determine executable to run|No rule to make target|no such command/i;
/** Python modules that are check runners themselves when they are missing. */
const RUNNER_MODULES = new Set(["pytest", "unittest", "mypy", "ruff", "pyright"]);
const ANSI = /\x1b(?:\[[0-9;?]*[ -\/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[()][A-Z0-9]|[=>78])/g;

function lastBytes(text: string): string {
  const bytes = Buffer.from(text, "utf8");
  let from = Math.max(0, bytes.length - TAIL_BYTES);
  // Do not start in the middle of a character.
  while (from < bytes.length && (bytes[from] & 0xc0) === 0x80) from++;
  return bytes.toString("utf8", from);
}

/** The check itself is not there, so nothing ran. A missing module that the project's own code imports is a failure. */
export function isMissing(exit: number | null, tail: string, command = ""): boolean {
  if (exit === 127) return true;
  if (!exit || summarize(tail).failed !== null) return false;
  if (/^npm (error|ERR!) Missing script:/m.test(tail)) return true;
  if (tail.trim().split("\n").length > 6 || !NOT_THERE.test(tail)) return false;
  const module = /No module named ['"]?([\w.-]+)/.exec(tail)?.[1];
  if (!module) return true;
  if (RUNNER_MODULES.has(module)) return true;
  const asked = new RegExp("\\b(?:python[\\d.]*|py)\\s+-m\\s+" + module.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b");
  return asked.test(command);
}

export async function runCheck(opts: {
  box: BoxSpec;
  command: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onOutput?: (text: string) => void;
  wrap?: (argv: string[]) => { command: string; args: string[] };
  scratch?: boolean; // false: writes outside the project fail instead of being thrown away
}): Promise<CheckRun> {
  if (!opts.wrap && !opts.signal?.aborted) await prepareBox(opts.box.project, opts.box.reads);
  const started = Date.now();
  let raw = "";
  let timedOut = false;
  const done = (exit: number | null): CheckRun => {
    const output = raw.replace(ANSI, "").slice(-MAX_OUTPUT);
    return { command: opts.command, exit, seconds: (Date.now() - started) / 1000, timedOut, missing: isMissing(exit, output, opts.command), tail: lastBytes(output), output, summary: summarize(output) };
  };
  if (opts.signal?.aborted) return done(null);

  return new Promise((resolve) => {
    const argv = ["bash", "-c", opts.command];
    // A check runs as it would on his computer: its tests may write outside the project, and nothing stays.
    let run: { command: string; args: string[] };
    try {
      run = opts.wrap ? opts.wrap(argv) : boxCommand({ ...opts.box, scratch: opts.scratch ?? true }, argv);
    } catch (error) {
      if (!(error instanceof NoThrowaway)) throw error;
      raw = error.message; // nothing ran, and this says why
      return resolve(done(null));
    }
    // Its own process group, so one signal reaches pasta, bwrap and everything under them.
    const child = spawn(run.command, run.args, { cwd: opts.box.project, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    if (!opts.wrap) child.once("close", guardGit(opts.box.project));
    let stopped = false;
    let drain: NodeJS.Timeout | undefined;
    const killGroup = () => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // The group is already gone.
      }
    };
    const stop = () => {
      stopped = true;
      killGroup();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, opts.timeoutMs ?? 120_000);
    opts.signal?.addEventListener("abort", stop, { once: true });
    const finish = (exit: number | null) => {
      clearTimeout(timer);
      clearTimeout(drain);
      opts.signal?.removeEventListener("abort", stop);
      // bwrap speaks first only when it could not set the box up, so the command never ran: once more, read-only.
      const unbuilt = !opts.wrap && !stopped && exit !== 0 && opts.scratch !== false && raw.startsWith("bwrap: ");
      resolve(unbuilt ? runCheck({ ...opts, scratch: false }) : done(stopped ? null : exit));
    };
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (text: string) => {
        raw += text;
        if (raw.length > MAX_OUTPUT * 2) raw = raw.slice(-MAX_OUTPUT);
        opts.onOutput?.(text);
      });
    }
    child.on("error", (error) => {
      raw += error.message;
      finish(null);
    });
    child.on("exit", () => {
      killGroup(); // whatever the command left running in the background
      // Something that left the group may still hold the pipes open.
      drain = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
      }, 1000);
    });
    child.on("close", (code) => finish(code));
  });
}
