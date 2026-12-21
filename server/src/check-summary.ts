import type { GateResult, ReceiptCheck } from "./types.ts";

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.replace(/\s+/g, " ").replace(/[:.]+$/, "").trim().slice(0, 80);
    if (!name || /^failing tests?$/i.test(name) || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

/** Read failing and passing test names from common Node, TAP, Jest and Mocha output. */
export function parseTestFailure(output: string): { failedTests: string[]; passedTests: number } {
  const text = String(output || "").replace(ANSI, "");
  const failed: string[] = [];
  const passed: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m = /^(?:✖|✗|×)\s+(.+?)(?:\s+\(\d+(?:\.\d+)?\s*ms\))?$/.exec(line);
    if (m) {
      failed.push(m[1]);
      continue;
    }
    m = /^not ok\s+\d+\s*-\s*(.+?)(?:\s+#.*)?$/.exec(line);
    if (m) {
      failed.push(m[1]);
      continue;
    }
    m = /^(?:✔|✓|√)\s+(.+?)(?:\s+\(\d+(?:\.\d+)?\s*ms\))?$/.exec(line);
    if (m) {
      passed.push(m[1]);
      continue;
    }
    m = /^ok\s+\d+\s*-\s*(.+?)(?:\s+#.*)?$/.exec(line);
    if (m) passed.push(m[1]);
  }
  let reported = -1;
  for (const re of [/^\s*ℹ\s+pass\s+(\d+)\s*$/m, /^\s*#\s+pass\s+(\d+)\s*$/m, /Tests:\s+(\d+)\s+passed/i]) {
    const m = re.exec(text);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) {
        reported = n;
        break;
      }
    }
  }
  const failedTests = uniqueNames(failed);
  const passCount = reported >= 0 ? reported : uniqueNames(passed).length;
  return { failedTests, passedTests: passCount };
}

export function shortCheckCommand(command: string, max = 80): string {
  const oneLine = String(command || "").replace(/\s+/g, " ").trim();
  return oneLine.length > max ? oneLine.slice(0, max) + "..." : oneLine;
}

function testLabel(name: string): string {
  return /test$/i.test(name) ? "`" + name + "`" : "`" + name + "` test";
}

/** One-line summary for a failed edit turn or a check-only failed turn. */
export function failedCheckSummary(
  command: string,
  result: { failedTests?: string[]; passedTests?: number } | undefined,
  checkOnly: boolean,
): string {
  const prefix = checkOnly ? "Check failed: " : "The check failed: ";
  const failed = result?.failedTests || [];
  const passedCount = Math.max(0, Number(result?.passedTests || 0));
  if (failed.length === 1) {
    const label = testLabel(failed[0]);
    if (passedCount > 0) {
      return prefix + "only " + label + " did not pass; " + (passedCount === 1 ? "the other test passed." : "the other " + passedCount + " tests passed.");
    }
    return prefix + label + " did not pass.";
  }
  if (failed.length > 1) {
    const labels = failed.map(testLabel);
    const list = labels.length === 2 ? labels[0] + " and " + labels[1] : labels.slice(0, -1).join(", ") + ", and " + labels[labels.length - 1];
    const tail = passedCount > 0 ? "; " + (passedCount === 1 ? "the other test passed." : passedCount + " other tests passed.") : ".";
    return prefix + list + " did not pass" + tail;
  }
  const short = shortCheckCommand(command);
  if (checkOnly) return short ? "Check failed: `" + short + "` did not pass." : "Check failed: the check did not pass.";
  return short ? "The command `" + short + "` failed." : "A command failed.";
}

function latestCheck(checks: ReceiptCheck[], afterAt: number | null): { check: ReceiptCheck; index: number } | null {
  let found: { check: ReceiptCheck; index: number } | null = null;
  for (let i = 0; i < checks.length; i++) {
    const c = checks[i];
    if (afterAt !== null && c.at <= afterAt) continue;
    if (!found || c.at >= found.check.at) found = { check: c, index: i };
  }
  return found;
}

/** Add the failing test name from the check tool output when the gate only had a command. */
export function applyCheckSummary(gate: GateResult): void {
  if (gate.verdict !== "FAILED" && gate.verdict !== "CHECK_FAILED") return;
  const lastEditAt = gate.edits.length ? Math.max(...gate.edits.map((e) => e.at)) : null;
  const latest = latestCheck(gate.checks, gate.verdict === "FAILED" ? lastEditAt : null);
  if (!latest || latest.check.passed) return;
  if (!latest.check.failedTests?.length && gate.verdict === "FAILED" && gate.source === "rattle") return;
  gate.summary = failedCheckSummary(latest.check.command, latest.check, gate.verdict === "CHECK_FAILED");
}
