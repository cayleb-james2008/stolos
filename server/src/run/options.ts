import type { Store } from "../store.ts";
import type { Connections } from "../connections.ts";

export type RunsOptions = {
  store: Store;
  fxPath?: string;
  fxHome?: string;
  connections?: Connections | null;
  idleMs?: number;
  cancelGraceMs?: number;
  steerTimeoutMs?: number;
  /** How long a run that changed nothing may look before Stolos stops it. */
  lookMs?: number;
  checkTimeoutMs?: number;
  /** His ChatGPT login file; only its expiry time is read. */
  chatgptAuth?: string;
};

export const setting = (given: number | undefined, env: string, fallback: number): number => {
  if (given !== undefined) return Math.max(0, given);
  const n = Number(process.env[env] ?? NaN);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
