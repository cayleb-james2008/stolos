import { isCheckCommand, isMutatingCommand } from "./shell.ts";
import type { GateResult, ReceiptCheck, ReceiptStep, ReceiptStepFailure } from "./types.ts";
import type { PermissionMode } from "./permission-mode.ts";
import type { Runtime, TurnRuntime } from "./engine-types.ts";

export const MAX_CONTINUATIONS = 3;
export const MAX_REPAIRS = 2;
export const OUTPUT_TAIL_MAX = 1200;

export type RepairAttemptRecord = {
  attempt: number;
  edited: string[];
  command: string;
  exitCode: number | null;
  outputTail: string;
};

export type AutonomyState = {
  continuations: number;
  repairs: number;
  stopped: boolean;
  previousRepairs: RepairAttemptRecord[];
};

export type AutonomyDecision =
  | { kind: "none" }
  | {
      kind: "stop";
      reason: string;
      text: string;
      remaining?: string;
      failure?: ReceiptStepFailure;
      tried?: RepairAttemptRecord[];
    }
  | { kind: "continuation"; label: string; index: number }
  | {
      kind: "repair";
      attempt: number;
      failure: ReceiptStepFailure;
      previous: RepairAttemptRecord[];
    };

export function newAutonomyState(): AutonomyState {
  return { continuations: 0, repairs: 0, stopped: false, previousRepairs: [] };
}

export function tailText(text: unknown, max = OUTPUT_TAIL_MAX): string {
  const s = String(text ?? "").replace(/\r\n?/g, "\n");
  if (s.length <= max) return s;
  return "..." + s.slice(-max);
}

export function parseNextStep(text: unknown): string | null {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^\s*(?:[*_]{0,2})Next step(?:[*_]{0,2})\s*:\s*(?:[*_]{0,2})\s*(.*)$/i.exec(lines[i]);
    if (!m) continue;
    const label = m[1]
      .replace(/[*_`"'“”]+/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
    return label || null;
  }
  return null;
}

export function isTerminalNextStep(label: string): boolean {
  const l = label.toLowerCase().replace(/[.!]+$/g, "").trim();
  if (/^(none|n\/a|no next step|nothing|nothing left|done|complete|completed|finished|goal done|all done|no further steps?|stop)$/.test(l)) return true;
  return /^(none|nothing)\b.*\b(left|remaining|next)/.test(l);
}

export function needsUserDecision(label: string): boolean {
  if (/\?/.test(label)) return true;
  return /\b(ask|confirm|decide|decision|choose|choice|clarify|clarification|user|owner|approval|permission|prefer|preference|which|whether|should i|do you want|wait for|need you)\b/i.test(label);
}

const CHECK_CONFIG_BASENAME =
  "package\\.json|package-lock\\.json|pnpm-lock\\.yaml|yarn\\.lock|bun\\.lockb?|bunfig\\.toml|tsconfig(?:\\.[^/]+)?\\.json|jsconfig(?:\\.[^/]+)?\\.json|jest\\.config\\.[^/]+|vitest\\.config\\.[^/]+|playwright\\.config\\.[^/]+|vite\\.config\\.[^/]+|babel\\.config\\.[^/]+|eslint\\.config\\.[^/]+|\\.eslintrc[^/]*|\\.mocharc[^/]*|pytest\\.ini|tox\\.ini|pyproject\\.toml|setup\\.cfg|Makefile|makefile|Cargo\\.toml|Cargo\\.lock|go\\.mod|go\\.sum";
const CHECK_CONFIG_RE = new RegExp("(^|/)(" + CHECK_CONFIG_BASENAME + ")$", "i");

export function isTestOrCheckConfigPath(raw: string | null | undefined): boolean {
  const p = String(raw ?? "").replace(/\\/g, "/").replace(/^\.\//, "");
  if (!p) return false;
  if (/(^|\/)(__tests__|tests?|specs?|__mocks__)\//i.test(p)) return true;
  if (/\.(test|spec)\.[^/]+$/i.test(p)) return true;
  return CHECK_CONFIG_RE.test(p);
}

/** A real product edit, not a failed attempt and not an approved one-way shell probe. */
export function isProductEdit(edit: { outcome?: string; kind?: string; path?: string | null; command?: string }): boolean {
  if (edit.outcome === "failed") return false;
  if (edit.kind === "shell" && !edit.path) return isMutatingCommand(edit.command || "");
  return true;
}

export function shellTouchesCheckConfig(cmd: string): boolean {
  return (
    /(?:^|[\s/'"(])(?:tests?|__tests__|specs?|__mocks__)\//i.test(cmd) ||
    /\.(?:test|spec)\.[A-Za-z0-9]+/i.test(cmd) ||
    new RegExp("(^|[\\s/'\"(])(?:" + CHECK_CONFIG_BASENAME + ")(?=$|[\\s/'\");,&|])", "i").test(cmd)
  );
}

export function repairViolation(turn: TurnRuntime): { reason: string; paths: string[] } | null {
  if (turn.autonomy?.kind !== "repair") return null;
  const paths: string[] = [];
  for (const edit of turn.edits) {
    if (edit.path && isTestOrCheckConfigPath(edit.path)) {
      if (!paths.includes(edit.path)) paths.push(edit.path);
      continue;
    }
    if (edit.kind === "shell" && edit.command && shellTouchesCheckConfig(edit.command)) {
      const label = "shell: " + edit.command.replace(/\s+/g, " ").slice(0, 100);
      if (!paths.includes(label)) paths.push(label);
    }
  }
  if (!paths.length) return null;
  return { reason: "test_or_check_config_edit", paths };
}

function successfulEditLabels(turn: TurnRuntime): string[] {
  const out: string[] = [];
  for (const e of turn.edits) {
    if (!isProductEdit(e)) continue;
    const label = e.path || (e.kind === "shell" ? "shell: " + (e.command || "").replace(/\s+/g, " ").slice(0, 80) : e.kind || "edit");
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

/**
 * Allowlisted checks embedded in an approved one-way shell command. Only a plain top-level
 * `&&` chain is accepted, with no masking or ordering operators, and only checks followed by
 * verification steps (so a later mutation cannot make a pre-edit check look post-edit).
 */
export function chainVerifyCommands(command: string): string[] {
  const raw = String(command || "");
  const segments: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && quote === '"' && i + 1 < raw.length) {
        cur += raw[++i];
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "\\") {
      if (i + 1 >= raw.length) return [];
      cur += ch + raw[++i];
      continue;
    }
    if (ch === "&" && raw[i + 1] === "&") {
      segments.push(cur);
      cur = "";
      i++;
      continue;
    }
    if (/[;|&\n\r()<>`]/.test(ch)) return [];
    if (ch === "$" && raw[i + 1] === "(") return [];
    cur += ch;
  }
  if (quote) return [];
  segments.push(cur);
  if (segments.some((s) => !s.trim())) return [];
  const first = (s: string) => s.trim().split(/\s+/)[0].replace(/^!/, "");
  const trivial = /^(test|\[|true|false)$/;
  const control = /^(test|\[|git|true|false|do|done|then|else|elif|fi|if|for|while|until|case|esac|select|time|\{|\}|!)$/;
  if (segments.some((s) => control.test(first(s)) && !trivial.test(first(s)))) return [];
  const out: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i].trim();
    const f = first(seg);
    if (trivial.test(f) || !isCheckCommand(seg)) continue;
    const tailOk = segments.slice(i + 1).every((s) => {
      const sf = first(s);
      return trivial.test(sf) || isCheckCommand(s.trim());
    });
    if (!tailOk) continue;
    if (!out.includes(seg)) out.push(seg);
  }
  return out;
}

function lastStepWasOneWay(turn: TurnRuntime): boolean {
  if (!turn.edits.length) return false;
  let latest = turn.edits[0];
  for (const e of turn.edits) if (e.at >= latest.at) latest = e;
  if (latest.doorClass !== "one-way") return false;
  // A separate later check step is the last step, unless the check ran inside the same shell tool call.
  const later = [
    ...turn.checks.filter((c) => c.at > latest.at && c.toolCallId !== latest.toolCallId),
    ...turn.readOnly.filter((r) => r.at > latest.at && r.toolCallId !== latest.toolCallId),
  ];
  return later.length === 0;
}

function failureOf(check: ReceiptCheck): ReceiptStepFailure {
  return {
    command: check.command,
    exitCode: check.exitCode,
    outputTail: check.outputTail || "",
  };
}

function describeTried(records: RepairAttemptRecord[]): string {
  if (!records.length) return "no repair edits were recorded";
  return records
    .map((r) => "attempt " + r.attempt + " edited " + (r.edited.length ? r.edited.join(", ") : "no files"))
    .join("; ");
}

function lastLine(text: string): string {
  const lines = String(text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return "";
  const failure = [...lines].reverse().find((l) => /^(✖|✕|×|not ok|FAIL|Error|AssertionError)/.test(l));
  const last = lines[lines.length - 1];
  const summary = failure && failure !== last ? failure + " / " + last : last;
  return summary.slice(0, 260);
}

export function decideAutonomy(rt: Runtime, turn: TurnRuntime, gate: GateResult, mode: PermissionMode): AutonomyDecision {
  const chain = rt.autonomy;
  if (!chain) return { kind: "none" };
  if (chain.stopped) {
    rt.autonomy = null;
    return { kind: "none" };
  }

  const violation = repairViolation(turn);
  if (violation) {
    rt.autonomy = null;
    return {
      kind: "stop",
      reason: "test_or_check_config_edit",
      text: "Stopped repair: the attempt edited test or check configuration (" + violation.paths.join(", ") + "). Proof is not verified.",
    };
  }

  const lastCheck = turn.checks.length ? turn.checks[turn.checks.length - 1] : null;
  const failed = lastCheck && !lastCheck.passed ? lastCheck : null;
  if (turn.autonomy?.kind === "repair" && turn.repairUnchangedRerun) {
    const failure = failed ? failureOf(failed) : turn.autonomy.failure;
    const tried: RepairAttemptRecord[] = [
      ...chain.previousRepairs,
      { attempt: turn.autonomy.attempt, edited: [], command: failure.command, exitCode: failure.exitCode, outputTail: failure.outputTail },
    ];
    rt.autonomy = null;
    return {
      kind: "stop",
      reason: "unchanged_rerun",
      text:
        "Stopped repair: the check `" +
        failure.command.slice(0, 120) +
        "` was run again without a change (exit " +
        (failure.exitCode === null ? "unknown" : failure.exitCode) +
        "). Proof is not verified.",
      failure,
      tried,
    };
  }

  if (gate.verdict === "NOT VERIFIED" && turn.autonomy?.kind !== "repair") {
    const label = parseNextStep(turn.assistantText || "");
    rt.autonomy = null;
    if (!label || isTerminalNextStep(label)) return { kind: "none" };
    return {
      kind: "stop",
      reason: "gate_failed",
      remaining: label,
      text: "Stopped before the next step because the last turn was not verified (" + gate.summary + "). Still left: " + label + ".",
    };
  }

  if (failed) {
    const failure = failureOf(failed);
    if (turn.autonomy?.kind === "repair") {
      const edited = successfulEditLabels(turn);
      const record: RepairAttemptRecord = {
        attempt: turn.autonomy.attempt,
        edited,
        command: failure.command,
        exitCode: failure.exitCode,
        outputTail: failure.outputTail,
      };
      chain.previousRepairs.push(record);
      if (!edited.length && failure.command.trim() === turn.autonomy.failure.command.trim()) {
        rt.autonomy = null;
        return {
          kind: "stop",
          reason: "unchanged_rerun",
          text:
            "Stopped repair: the check `" +
            failure.command.slice(0, 120) +
            "` failed again without a change (exit " +
            (failure.exitCode === null ? "unknown" : failure.exitCode) +
            ").",
          failure,
          tried: [...chain.previousRepairs],
        };
      }
      if (chain.repairs >= MAX_REPAIRS) {
        const tried = [...chain.previousRepairs];
        rt.autonomy = null;
        const out = lastLine(failure.outputTail);
        return {
          kind: "stop",
          reason: "repair_limit",
          text:
            "Stopped after " +
            MAX_REPAIRS +
            " repair attempts. Still failing: `" +
            failure.command.slice(0, 120) +
            "` (exit " +
            (failure.exitCode === null ? "unknown" : failure.exitCode) +
            "). Failing output: " +
            (out || "(no output)") +
            ". Tried: " +
            describeTried(tried) +
            ".",
          failure,
          tried,
        };
      }
    } else {
      chain.repairs = 0;
      chain.previousRepairs = [];
    }

    if (chain.repairs < MAX_REPAIRS) {
      const attempt = chain.repairs + 1;
      chain.repairs = attempt;
      return { kind: "repair", attempt, failure, previous: [...chain.previousRepairs] };
    }
    return { kind: "none" };
  }

  if (gate.verdict === "FAILED" || gate.verdict === "CHECK_FAILED") {
    rt.autonomy = null;
    return {
      kind: "stop",
      reason: "gate_failed",
      text: "Stopped before the next step because the last turn was not verified (" + gate.summary + ").",
    };
  }

  chain.repairs = 0;
  chain.previousRepairs = [];

  if (turn.autonomy?.kind === "repair") {
    const edited = successfulEditLabels(turn);
    const ok = gate.verdict === "VERIFIED" && edited.length > 0;
    const prior = turn.autonomy.failure;
    const tried: RepairAttemptRecord[] = [
      ...chain.previousRepairs,
      { attempt: turn.autonomy.attempt, edited, command: prior.command, exitCode: prior.exitCode, outputTail: prior.outputTail },
    ];
    rt.autonomy = null;
    if (ok) return { kind: "none" };
    const out = lastLine(prior.outputTail);
    const failing =
      " Still failing: `" +
      prior.command.slice(0, 120) +
      "` (exit " +
      (prior.exitCode === null ? "unknown" : prior.exitCode) +
      "). Failing output: " +
      (out || "(no output)") +
      ". Tried: " +
      describeTried(tried) +
      ".";
    const text =
      chain.repairs >= MAX_REPAIRS
        ? "Stopped after " + MAX_REPAIRS + " repair attempts." + failing + " (" + gate.summary + ")"
        : "Stopped repair: the attempt did not verify the check with a product edit (" + gate.summary + ")." + failing;
    return {
      kind: "stop",
      reason: "repair_unverified",
      text,
      failure: prior,
      tried,
    };
  }

  const label = parseNextStep(turn.assistantText || "");
  if (!label || isTerminalNextStep(label)) {
    rt.autonomy = null;
    return { kind: "none" };
  }
  if (needsUserDecision(label)) {
    rt.autonomy = null;
    return {
      kind: "stop",
      reason: "needs_decision",
      remaining: label,
      text: "Stopped before the next step because it needs your decision: " + label + ".",
    };
  }
  if (lastStepWasOneWay(turn) && mode !== "full-access") {
    rt.autonomy = null;
    return {
      kind: "stop",
      reason: "last_step_one_way",
      remaining: label,
      text: "Stopped before the next step because the last step was one-way and this run is not in Full access: " + label + ".",
    };
  }
  if (chain.continuations >= MAX_CONTINUATIONS) {
    rt.autonomy = null;
    return {
      kind: "stop",
      reason: "continuation_limit",
      remaining: label,
      text: "Stopped after " + MAX_CONTINUATIONS + " automatic steps. Still left: " + label + ".",
    };
  }
  chain.continuations += 1;
  return { kind: "continuation", label, index: chain.continuations };
}

export function continuationPrompt(label: string): string {
  return (
    "Continue the same goal from the user's earlier request. Next step: " +
    label +
    "\n\nWork only on this next step now. Keep the run's mode rules: reversible steps run under Auto, one-way steps still need approval unless the run is Full access, and Ask still asks. " +
    "When this step ends, end your final reply with exactly one plain line `Next step: <short step>` only if clear steps remain; omit it when the goal is done, when the next step needs a decision only the user can make, or when the user said to stop."
  );
}

export function repairPrompt(attempt: number, failure: ReceiptStepFailure, previous: RepairAttemptRecord[]): string {
  const lines = [
    "A check failed at the end of the previous step. Repair the cause yourself now: repair attempt " +
      attempt +
      " of " +
      MAX_REPAIRS +
      ".",
    "Failed check: " + failure.command,
    "Exit code: " + (failure.exitCode === null ? "unknown" : String(failure.exitCode)),
    "Failing output (tail):",
    failure.outputTail || "(no output)",
  ];
  if (previous.length) {
    lines.push(
      "Earlier repair attempts: " +
        previous
          .map((p) => "attempt " + p.attempt + " edited " + (p.edited.length ? p.edited.join(", ") : "no files") + " and still failed with exit " + (p.exitCode === null ? "unknown" : String(p.exitCode)))
          .join("; "),
    );
  }
  lines.push(
    "",
    "Read the failure output, find the cause in the workspace, fix the product code, and re-run the check. " +
      "Do not re-run the same command unchanged. Do not edit tests, test files, package scripts or check configuration to make the check pass. " +
      "Do not silence, bypass, or weaken the check. If the check itself is wrong, stop and explain instead of editing the test. " +
      "After the check passes, report the fix in one short paragraph and stop; do not include a Next step line.",
  );
  return lines.join("\n");
}

export function stepForTurn(turn: TurnRuntime): ReceiptStep | undefined {
  const a = turn.autonomy;
  if (!a) return undefined;
  if (a.kind === "continuation") return { kind: "continuation", index: a.index, max: MAX_CONTINUATIONS, label: a.label, fromTurnId: a.fromTurnId };
  return { kind: "repair", attempt: a.attempt, max: MAX_REPAIRS, fromTurnId: a.fromTurnId, failure: a.failure };
}
