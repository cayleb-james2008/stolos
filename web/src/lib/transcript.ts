import type { GrantCovers } from "./grant-copy";
import type {
  ConfigOption,
  DoneContract,
  GateResult,
  PermissionOption,
  PolicyDecision,
  PromptImage,
  ToolState,
} from "./types";

export type AgentRole = "user" | "agent" | "thought" | "steer";

export type MessageItem = {
  kind: "message";
  id: string;
  role: AgentRole;
  text: string;
  at: number;
  messageId: string;
  images?: PromptImage[];
};
export type NoticeItem = { kind: "notice"; id: string; text: string; tone: "info" | "warn" | "error"; detail?: string; at: number };
export type PlanItem = { kind: "plan"; id: string; entries: Array<{ content?: string; priority?: string; status?: string }>; at: number };
export type ToolItem = { kind: "tool"; id: string };
export type ProofItem = { kind: "proof"; id: string; gate: GateResult; turnId: string | null; at: number };
export type ContinuationItem = {
  kind: "continuation";
  id: string;
  turnId: string;
  fromTurnId?: string;
  index: number;
  max: number;
  label: string;
  at: number;
};
export type RepairFailure = { command: string; exitCode: number | null; outputTail: string };
export type RepairAttemptInfo = { attempt: number; edited: string[]; command: string; exitCode: number | null; outputTail: string };
export type RepairItem = {
  kind: "repair";
  id: string;
  turnId: string;
  fromTurnId?: string;
  attempt: number;
  max: number;
  failure: RepairFailure;
  previousAttempts: RepairAttemptInfo[];
  at: number;
};
export type TranscriptItem = MessageItem | NoticeItem | PlanItem | ToolItem | ProofItem | ContinuationItem | RepairItem;

export type PermissionReq = {
  requestId: string;
  sessionId: string;
  toolCallId: string | null;
  tool: ToolState | null;
  options: PermissionOption[];
  /** Absent on old stored events; the card then renders exactly as before. */
  doorClass?: "reversible" | "one-way" | "read-only";
  doorReason?: string;
  /** Run permission mode when the card was raised; absent on old stored events. */
  mode?: "ask" | "auto" | "full-access";
  reversibleFiles?: string[];
  /** What the reversible grant covers in this turn; absent on old stored events. */
  grantCovers?: GrantCovers;
  at: number;
};

export type TurnUsage = { totalTokens?: number; inputTokens?: number; outputTokens?: number; cachedReadTokens?: number } | null;

export type Transcript = {
  items: TranscriptItem[];
  tools: Record<string, ToolState>;
  toolOrder: string[];
  toolEventSeq: Record<string, number>;
  permissions: PermissionReq[];
  /** Latest evaluated permission decision; null for old records without source/hash. */
  lastPolicy: PolicyDecision | null;
  gate: GateResult | null;
  done_contract: DoneContract | null;
  usage: { used: number | null; size: number | null };
  lastTurnUsage: TurnUsage;
  running: boolean;
  turnId: string | null;
  stopReason: string | null;
  error: string | null;
  configOptions: ConfigOption[];
  commands: Array<{ name: string; description?: string }>;
  title: string | null;
  ignoredMessageIds: string[];
  seq: number;
};
