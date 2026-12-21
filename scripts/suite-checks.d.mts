export type CheckRun = {
  name: string;
  command: string;
  passed: boolean;
  exitCode: number | null;
  at: number | null;
  turnId: string;
  baseline: boolean;
  chained?: boolean;
  chainFailed?: boolean;
  parts?: string[];
  failedPart?: string;
};

export function isTestOrCheckConfigPath(raw: string | null | undefined): boolean;
export function firstRealEditAt(edits: Array<{ at?: number; path?: string | null; outcome?: string }> | null | undefined): number | null;
export function splitCheckCommand(command: string): { chained: boolean; safe: boolean; parts: string[] };
export function summarizeChecks(
  rawChecks: Array<{ command?: string; passed?: boolean; exitCode?: number | null; at?: number | null; turnId?: string; outputTail?: string }> | null | undefined,
  rawEdits: Array<{ at?: number; path?: string | null; outcome?: string }> | null | undefined,
  patterns: string[],
): {
  checkRuns: CheckRun[];
  requiredCheckRuns: CheckRun[][];
  baselineChecks: number;
  failedChecks: number;
  repairs: number;
  allRequiredChecksRan: boolean;
  finalCheckPassed: boolean;
  firstTryPass: boolean;
  reproducedBeforeFix: boolean;
};
