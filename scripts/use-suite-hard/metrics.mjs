// Turn metrics for the hard use suite: tool steps, automatic repairs, check runs and
// whether each required check passed first try without a repair.

const norm = (s) => String(s).replace(/\s+/g, " ").trim().toLowerCase();

function matchesPattern(command, pattern) {
  const cmd = norm(command);
  const p = norm(pattern);
  return cmd === p || cmd.startsWith(p + " ") || cmd.includes(p);
}

function runKey(check) {
  return [check.turnId || "", check.at ?? "", norm(check.command)].join("|");
}

export function extractMetrics(task, events, promptStartAt) {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  let steps = 0;
  let repairTurns = 0;
  let continuationTurns = 0;
  const checks = [];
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
      for (const c of Array.isArray(result.checks) ? result.checks : []) {
        checks.push({
          command: String(c.command || ""),
          passed: Boolean(c.passed),
          exitCode: c.exitCode ?? null,
          at: c.at ?? ev.at,
          turnId: finalGateTurnId,
        });
      }
    }
  }
  const patterns = (task.checkPatterns || (task.check ? [task.check] : [])).filter(Boolean);
  const runsByPattern = patterns.map((p) => checks.filter((c) => matchesPattern(c.command, p)));
  const matched = new Map();
  for (const runs of runsByPattern) {
    for (const run of runs) matched.set(runKey(run), run);
  }
  const failedChecks = [...matched.values()].filter((r) => !r.passed).length;
  const allPatternsRan = patterns.length > 0 && patterns.every((_, i) => runsByPattern[i].length > 0);
  const everyPatternFirstPassed = allPatternsRan && runsByPattern.every((runs) => runs[0].passed === true);
  const everyPatternFinalPassed = allPatternsRan && runsByPattern.every((runs) => runs[runs.length - 1].passed === true);
  const repairs = Math.max(failedChecks, repairTurns);
  const finalEndedAt = finalGateTurnId && endedAtByTurn.has(finalGateTurnId) ? endedAtByTurn.get(finalGateTurnId) : null;
  const seconds = finalEndedAt ? Number(Math.max(0, (finalEndedAt - promptStartAt) / 1000).toFixed(1)) : null;
  return {
    steps,
    repairTurns,
    continuationTurns,
    failedChecks,
    repairs,
    checkRuns: checks,
    requiredCheckRuns: runsByPattern,
    allRequiredChecksRan: allPatternsRan,
    finalCheckPassed: everyPatternFinalPassed,
    firstTryPass: everyPatternFinalPassed && everyPatternFirstPassed && repairs === 0,
    reproducedBeforeFix:
      allPatternsRan && runsByPattern.every((runs) => runs[0].passed === false && runs[runs.length - 1].passed === true),
    proofState: finalGate && finalGate.verdict ? String(finalGate.verdict) : "INCONCLUSIVE",
    proofSummary: finalGate && finalGate.summary ? String(finalGate.summary) : "No proof event arrived.",
    proofSource: finalGate && finalGate.source ? String(finalGate.source) : null,
    seconds,
  };
}
