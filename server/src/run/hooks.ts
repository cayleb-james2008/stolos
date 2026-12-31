// Pluggable lifecycle hooks shared across runs so feature lanes compose cleanly without editing run.ts.
import type { IntakeSpec, SessionRec, SwarmPost } from "../types.ts";

export type TurnContext = {
  sessionId: string;
  turnId: string;
  project: string;
  prompt: string;
  rec: SessionRec;
};

export type TurnOutcome = {
  stopReason: string;
  usage?: unknown;
  error?: string | null;
};

export type IntakeResult = {
  spec?: IntakeSpec;
  skipMemory?: boolean;
  skipSkills?: boolean;
  normalizedPrompt?: string;
  resolvedProject?: string | null;
};

export type RunHooks = {
  beforeTurn: (ctx: TurnContext) => Promise<void> | void;
  afterTurn: (ctx: TurnContext, outcome: TurnOutcome) => Promise<void> | void;
  resolveIntake: (ctx: TurnContext) => Promise<IntakeResult | null>;
  resolveMemory: (ctx: TurnContext) => Promise<void>;
  onWrapUp: (ctx: TurnContext) => Promise<boolean>;
  onSwarmEvent: (sessionId: string, post: SwarmPost) => Promise<void> | void;
};

/** Safe no-op hooks used until feature lanes register implementations. */
export function defaultHooks(): RunHooks {
  return {
    beforeTurn: () => {},
    afterTurn: () => {},
    resolveIntake: async () => null,
    resolveMemory: async () => {},
    onWrapUp: async () => false,
    onSwarmEvent: () => {},
  };
}

/** Fire a non-blocking lifecycle hook without ever letting a failure disrupt a run. */
export function fireHook(fn: () => unknown): void {
  try {
    void Promise.resolve(fn()).catch(() => {});
  } catch {
    // hook errors stay isolated from the turn loop
  }
}
