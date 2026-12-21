import type { CheckRun } from "../suite-checks.mjs";

export function extractMetrics(
  task: { checkPatterns?: string[]; check?: string },
  events: Array<{ seq?: number; type?: string; at?: number; data?: Record<string, unknown> }>,
  promptStartAt: number,
): {
  steps: number;
  repairTurns: number;
  continuationTurns: number;
  baselineChecks: number;
  failedChecks: number;
  repairs: number;
  checkRuns: CheckRun[];
  requiredCheckRuns: CheckRun[][];
  allRequiredChecksRan: boolean;
  finalCheckPassed: boolean;
  firstTryPass: boolean;
  reproducedBeforeFix: boolean;
  proofState: string;
  proofSummary: string;
  proofSource: string | null;
  seconds: number | null;
};
