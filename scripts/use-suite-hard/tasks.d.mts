export type HardSuiteVerify = {
  files?: Record<string, { includes?: string[]; excludes?: string[] }>;
  presentProject?: string[];
  absentProject?: string[];
  unchangedProject?: boolean;
  unchangedFiles?: string[];
  changedFiles?: string[];
  command?: string;
  script?: string;
  replyMatches?: string[];
  replyExcludes?: string[];
};

export type HardSuiteTask = {
  id: string;
  name: string;
  category: string;
  prompts: string[];
  check?: string;
  checkPatterns?: string[];
  verify: HardSuiteVerify;
  timeoutMs?: number;
};

export const PROOF_STATES: string[];
export const tasks: HardSuiteTask[];
