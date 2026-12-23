import fs from "node:fs";
import path from "node:path";
import { uid } from "../util.ts";
import { boxStatus, guardGit, type BoxSpec } from "../box.ts";
import { bareCheck, projectChecks, verifyChecks, runCheck, summarize, type CheckRun } from "../checks.ts";
import type { Snapshots } from "../snapshots.ts";

export const CHECK_TIMEOUT_MS = 180_000;
/** As many failing names as a check card lists. */
export const SHOWN_NAMES = 20;

/** One check of this run: which files it saw before and after, and how it ended. */
export type CheckFact = { command: string; exit: number | null; before: string; after: string; by: "agent" | "stolos"; seconds: number; line: string; tail: string; output: string; names: string[]; failed: number | null; timedOut: boolean; missing?: boolean };

export type ProofContext = {
  project: string;
  snapshots: Snapshots;
  /** The box for this run's checks, without a project mode. */
  box: BoxSpec;
  emit: (type: string, data: Record<string, unknown>) => void;
  timeoutMs?: number;
  /** A message to the agent that is not the user's, such as a check that keeps failing the same way. */
  nudge?: (text: string) => void;
};

/** What a check leaves behind (caches, reports) is new files only; anything else is a change. */
export async function onlyAdded(ctx: { snapshots: Snapshots; project: string }, from: string, to: string): Promise<boolean> {
  if (from === to) return true;
  return (await ctx.snapshots.changes(ctx.project, from, to)).every((c) => c.status === "added");
}

export function agentFact(command: string, exit: number, output: string, before: string, after: string, seconds: number): CheckFact {
  const s = summarize(output);
  // An exit code of 0 with reported failures is a failure.
  const real = exit === 0 && (s.failed ?? 0) > 0 ? 1 : exit;
  return { command, exit: real, before, after, by: "agent", seconds, line: (real !== 0 && s.failed === null && moduleError(output)) || s.line, tail: output.slice(-8192), output, names: s.names, failed: s.failed, timedOut: false };
}

export function checkState(exit: number | null, timedOut: boolean): string {
  return timedOut ? "timeout" : exit === 0 ? "passed" : "failed";
}

/** What to run on the final files, best first. A later one is only tried when the one before it is not installed;
 *  when the agent ran a check this turn, that one comes first. */
export function checkCandidates(turn: string[], earlier: string[], project: string, notThere: Set<string> = new Set()): string[] {
  const ran = [...(turn.length ? turn : earlier)].reverse().flatMap((c) => bareCheck(c, project)?.command ?? []);
  return [...new Set([...ran, ...projectChecks(project)])].filter((c) => !notThere.has(c));
}

/** The program a shell or env could not find: "sh: line 1: ./node_modules/.bin/tsc: No such file or directory". */
const NOT_FOUND = /(?:^|\n)\S*(?:sh|env):\s*(?:(?:line )?\d+:\s*)?['"‘]?([^\s:'"’]+)['"’]?:\s*(?:command not found|not found|No such file or directory)/;

/** The Python module a failing check said it needs, if it named one. */
export function moduleError(output: string): string {
  const module = /No module named ['"]?([\w.-]+)/.exec(output)?.[1];
  return module ? "No module named '" + module + "'" : "";
}

const RUNNER_MODULES = new Set(["pytest", "unittest", "mypy", "ruff", "pyright"]);
const PIP_PACKAGE: Record<string, string> = { PIL: "pillow", cv2: "opencv-python", yaml: "PyYAML", bs4: "beautifulsoup4", sklearn: "scikit-learn", dateutil: "python-dateutil" };

/** A Python module the check needs that is not there, when it is not a test runner. */
export function missingTool(output: string): boolean {
  const module = /No module named ['"]?([\w.-]+)/.exec(output)?.[1];
  return Boolean(module) && !RUNNER_MODULES.has(module!);
}

/** Why a check could not run at all, in plain words. */
export function missingLine(command: string, output: string): string {
  const module = /No module named ['"]?([\w.-]+)/.exec(output)?.[1];
  if (module && !RUNNER_MODULES.has(module)) {
    const pkg = PIP_PACKAGE[module] ?? module;
    return "Python module '" + module + "' is missing. Run `python3 -m pip install --user " + pkg + "`, then check again";
  }
  const script = /Missing script:\s*"?([\w:.-]+)/.exec(output)?.[1];
  if (script) return 'this project has no "' + script + '" script';
  const program = module ?? NOT_FOUND.exec(output)?.[1] ?? command.split(/\s+/).find((w) => !w.includes("=")) ?? command;
  return path.basename(program) + " is not installed here";
}

type Asked = { by?: "agent" | "stolos"; timeoutMs?: number; marks?: { from: string; to: () => Promise<string> } };

async function shown(ctx: ProofContext, turnId: string, command: string, when: "after" | "before" | "old-tests", box: BoxSpec, run: string, signal: AbortSignal, asked: Asked = {}): Promise<CheckRun> {
  const id = uid("check");
  const base = { id, turnId, command, by: asked.by ?? "stolos", when };
  const timeoutMs = asked.timeoutMs ?? ctx.timeoutMs ?? CHECK_TIMEOUT_MS;
  ctx.emit("check", { ...base, state: "running", exit: null, seconds: 0, line: "", names: [], tail: "" });
  const result = await runCheck({ box, command: run, timeoutMs, signal });
  const s = result.summary;
  const line = result.timedOut ? "Still not finished after " + Math.round(timeoutMs / 60_000) + " minutes" : signal.aborted ? "Stopped" : result.missing ? missingLine(command, result.tail) : s.line;
  const marks = asked.marks ? { from: asked.marks.from, to: await asked.marks.to() } : {};
  ctx.emit("check", { ...base, state: signal.aborted ? "failed" : result.missing ? "missing" : checkState(result.exit, result.timedOut), exit: result.exit, seconds: result.seconds, line, names: s.names.slice(0, SHOWN_NAMES), tail: result.tail, ...marks });
  return result;
}

/** Stolos runs the check itself on the files as they are now. Returns null when it has no box. */
export async function runOnCurrent(ctx: ProofContext, turnId: string, command: string, end: string, signal: AbortSignal, asked: Asked = {}): Promise<CheckFact | null> {
  if (!boxStatus().ready) return null;
  const release = guardGit(ctx.box.project);
  let after = end;
  const marks = { from: end, to: async () => { const post = (await ctx.snapshots.take(ctx.project)).tree; after = (await onlyAdded(ctx, end, post)) ? end : post; return after; } };
  const result = await shown(ctx, turnId, command, "after", ctx.box, command, signal, { ...asked, marks }).finally(release);
  const exit = result.exit === 0 && (result.summary.failed ?? 0) > 0 ? 1 : result.exit;
  const { seconds, tail, output, timedOut, missing, summary } = result;
  const named = exit !== 0 && summary.failed === null && moduleError(output);
  return { command, exit, before: end, after, by: asked.by ?? "stolos", seconds, line: missing ? missingLine(command, tail) : named || summary.line, tail, output, names: summary.names, failed: summary.failed, timedOut, missing };
}

const quote = (text: string) => "'" + text.replaceAll("'", "'\\''") + "'";

/** The same command on the files from before the turn, or with only some of them put back, in a box that keeps
 *  nothing. Null when that could not be learned. */
export async function runOnStart(ctx: ProofContext, turnId: string, command: string, start: string, end: string, signal: AbortSignal, opts: { timeoutMs?: number; only?: (file: string) => boolean } = {}): Promise<CheckRun | null> {
  const only = opts.only ?? (() => true);
  const old = path.join(ctx.box.tmp, "before");
  fs.rmSync(old, { recursive: true, force: true });
  fs.mkdirSync(old, { recursive: true });
  try {
    const { remove } = await ctx.snapshots.patchPlan(ctx.project, end, start);
    await ctx.snapshots.applyTo(old, ctx.project, end, start, only);
    const list = path.join(ctx.box.tmp, "before-remove");
    fs.writeFileSync(list, remove.filter(only).map((f) => f + "\0").join(""));
    // Removals first, so a file that became a folder (or back) can be copied over.
    const prepared = "xargs -0 -r rm -f -- < /tmp/before-remove && cp -a --remove-destination /tmp/before/. . && bash -c " + quote(command);
    const result = await shown(ctx, turnId, command, opts.only ? "old-tests" : "before", { ...ctx.box, projectMode: "throwaway" }, prepared, signal, { timeoutMs: opts.timeoutMs });
    return result.timedOut || result.missing || signal.aborted || result.exit === null ? null : result;
  } finally {
    fs.rmSync(old, { recursive: true, force: true });
  }
}
