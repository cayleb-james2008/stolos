// Turn metrics for the hard use suite: tool steps, automatic repairs, check runs and
// whether each required check passed first try without a repair.
import { summarizeChecks } from "../suite-checks.mjs";

export function extractMetrics(task, events, promptStartAt) {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  let steps = 0;
  let repairTurns = 0;
  let continuationTurns = 0;
  const checks = [];
  const edits = [];
  const endedAtByTurn = new Map();
  let finalGate = null;
  let finalGateTurnId = "";
  for (const ev of sorted) {
    if (ev.type === "tool.call") steps++;
    else if (ev.type === "repair") repairTurns++;
    else if (ev.type === "continuation") continuationTurns++;
    else if (ev.type === "turn.ended") endedAtByTurn.set(String(ev.data?.turnId || ""), ev.at);
    else if (ev.type === "gate" && ev.data?.result) {
      const result = ev.data.result;
      finalGate = result;
      finalGateTurnId = String(ev.data?.turnId || "");
      for (const e of Array.isArray(result.edits) ? result.edits : []) {
        edits.push({ at: e.at ?? ev.at, path: e.path ?? null, outcome: e.outcome, kind: e.kind });
      }
      for (const c of Array.isArray(result.checks) ? result.checks : []) {
        checks.push({
          command: String(c.command || ""),
          passed: Boolean(c.passed),
          exitCode: c.exitCode ?? null,
          outputTail: c.outputTail ?? "",
          at: c.at ?? ev.at,
          turnId: finalGateTurnId,
        });
      }
    }
  }
  const patterns = (task.checkPatterns || (task.check ? [task.check] : [])).filter(Boolean);
  const checkSummary = summarizeChecks(checks, edits, patterns);
  const finalEndedAt = finalGateTurnId && endedAtByTurn.has(finalGateTurnId) ? endedAtByTurn.get(finalGateTurnId) : null;
  const seconds = finalEndedAt ? Number(Math.max(0, (finalEndedAt - promptStartAt) / 1000).toFixed(1)) : null;
  return {
    steps,
    repairTurns,
    continuationTurns,
    baselineChecks: checkSummary.baselineChecks,
    failedChecks: checkSummary.failedChecks,
    repairs: checkSummary.repairs,
    checkRuns: checkSummary.checkRuns,
    requiredCheckRuns: checkSummary.requiredCheckRuns,
    allRequiredChecksRan: checkSummary.allRequiredChecksRan,
    finalCheckPassed: checkSummary.finalCheckPassed,
    firstTryPass: checkSummary.firstTryPass,
    reproducedBeforeFix: checkSummary.reproducedBeforeFix,
    proofState: finalGate && finalGate.verdict ? String(finalGate.verdict) : "INCONCLUSIVE",
    proofSummary: finalGate && finalGate.summary ? String(finalGate.summary) : "No proof event arrived.",
    proofSource: finalGate && finalGate.source ? String(finalGate.source) : null,
    seconds,
  };
}
