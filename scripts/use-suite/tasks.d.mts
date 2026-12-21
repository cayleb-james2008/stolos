export type UseSuiteVerify = {
  files?: Record<string, { includes?: string[]; excludes?: string[] }>;
  presentProject?: string[];
  absentProject?: string[];
  presentRoot?: string[];
  absentRoot?: string[];
  unchangedProject?: boolean;
  command?: string;
  replyMatches?: string[];
  replyExcludes?: string[];
};

export type UseSuiteTask = {
  id: string;
  name: string;
  category: string;
  prompts: string[];
  newSessionBetweenTurns?: boolean;
  outsideFiles?: Record<string, string>;
  verify: UseSuiteVerify;
  timeoutMs?: number;
};

export const PROOF_STATES: string[];
export const tasks: UseSuiteTask[];
