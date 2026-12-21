import type { AcpConn } from "./acp.ts";
import type { Store } from "./store.ts";
import type { PermissionWaiter } from "./tools.ts";
import type { ConfigOption, DoneContract, FleetEvent, ReceiptCheck, ReceiptEdit, ReceiptReadOnly, ReceiptStep, ReceiptStepFailure, SessionRec, ToolState } from "./types.ts";
import type { AutonomyState } from "./autonomy.ts";
import type { WorkspaceSnapshot } from "./workspace-diff.ts";

export type TurnUndoBaselineFile = {
  size: number;
  mtimeMs: number;
  mode: number;
  bytes?: Buffer;
  reason?: string;
};
export type TurnUndoBaseline = {
  root: string;
  files: Map<string, TurnUndoBaselineFile>;
  dirs: Set<string>;
  truncated?: boolean;
};

export type EvidenceEventMeta = { seq: number; sessionId: string; turnId: string; type: string };

export type TurnRuntime = {
  id: string;
  startedAt: number;
  userRequest: string;
  edits: ReceiptEdit[];
  checks: ReceiptCheck[];
  readOnly: ReceiptReadOnly[];
  done: boolean;
  sessionId: string;
  done_contract?: DoneContract;
  contractBuffers?: Map<string, string>;
  contractSeen?: boolean;
  editStarted?: boolean;
  baselineCaptured?: boolean;
  evidenceEvents?: Map<number, EvidenceEventMeta>;
  toolEventSeq?: Map<string, number>;
  approvalEventSeq?: Map<string, number>;
  approvalInfo?: Map<string, { seq: number; approval: string; doorClass: string; doorReason: string }>;
  /** Per-turn batch grant for reversible edits. Cleared when the turn object ends. */
  reversibleGrant?: { grantedAt: number; requestId: string; eventSeq: number } | null;
  /** Workspace state captured when the turn starts, used to undo all of the turn's file changes. */
  undoBaseline?: TurnUndoBaseline;
  /** Per shell tool call workspace snapshot captured before the command can run. */
  stepSnapshots?: Map<string, WorkspaceSnapshot>;
  /** True for a turn started by continuation or repair, with its step metadata. */
  autonomy?: (ReceiptStep & { kind: "continuation"; fromTurnId: string }) | (Extract<ReceiptStep, { kind: "repair" }> & { fromTurnId: string });
  /** Full agent message text streamed in this turn, parsed for the final Next step line. */
  assistantText?: string;
  /** True when a repair turn re-ran the failed check without a successful change first. */
  repairUnchangedRerun?: boolean;
};

export type AutonomyTurnMeta =
  | { kind: "continuation"; index: number; max: number; label: string; fromTurnId: string }
  | { kind: "repair"; attempt: number; max: number; fromTurnId: string; failure: ReceiptStepFailure; previous?: Array<{ attempt: number; edited: string[]; command: string; exitCode: number | null; outputTail: string }> };

export type Runtime = {
  sessionId: string;
  conn: AcpConn | null;
  connecting: Promise<void> | null;
  fxSessionId: string | null;
  capabilities: any;
  configOptions: ConfigOption[];
  commands: Array<{ name: string; description?: string }>;
  unknownUpdateVariants: Set<string>;
  tools: Map<string, ToolState>;
  turn: TurnRuntime | null;
  permissions: Map<string, PermissionWaiter>;
  steers: Set<AbortController>;
  notices: string[];
  approvedWritePaths: Map<string, string | null>;
  allowAllWrites: boolean;
  idleTimer: NodeJS.Timeout | null;
  cancelTimer: NodeJS.Timeout | null;
  detaching: boolean;
  busy: number;
  promptInFlight: boolean;
  closing: boolean;
  creating: boolean;
  snapshotKeys: Map<string, string>;
  /** Per-user-prompt autonomy chain state (continuation and repair budgets). */
  autonomy: AutonomyState | null;
};

export type EngineEmit = (sessionId: string | undefined, type: string, data: Record<string, unknown>) => FleetEvent;

/**
 * Single home for server-side engine context fields. Web never needs these: they carry the
 * server Store, AcpConn, Runtime and PermissionWaiter. Each engine module's Ctx is a
 * documented Pick of this type; narrower views override a field explicitly.
 */
export type EngineContext = {
  store: Store;
  fxPath: string;
  idleMs: number;
  cancelGraceMs: number;
  steerTimeoutMs: number;
  runtimes: Map<string, Runtime>;
  closingSessions: Set<string>;
  gateQueues: Map<string, Promise<void>>;
  isDisposed: () => boolean;
  setDisposed: () => void;
  tick: () => number;
  emit: EngineEmit;
  eventsFor: (sessionId: string) => FleetEvent[];
  runtimeFor: (rec: SessionRec) => Runtime;
  ensureRuntime: (sessionId: string) => Promise<Runtime>;
  spawnRuntime: (rt: Runtime, resume: boolean) => Promise<void>;
  finishBrokenTurn: (rt: Runtime, stopReason: string, status: SessionRec["status"]) => void;
  finishTurn: (rt: Runtime, turn: TurnRuntime, result: any, err: Error | null) => void;
  startAutonomyTurn: (sessionId: string, text: string, meta: AutonomyTurnMeta) => Promise<{ turnId: string } | null>;
  applyConfig: (rt: Runtime, res: any, emit: boolean) => void;
  finishFsWriteTool: (rt: Runtime, w: PermissionWaiter, status: "completed" | "failed", text: string) => void;
  performFsWrite: (
    rt: Runtime,
    project: { path: string },
    abs: string,
    content: string,
    toolCallId?: string | null,
    snapshotKey?: string | null,
  ) => void;
  cancel: (sessionId: string) => { ok: boolean };
  onNotification: (rt: Runtime, method: string, params: any) => void;
  onToolUpdate: (rt: Runtime, u: any, isFirst: boolean) => void;
  onRequest: (rt: Runtime, method: string, params: any, rpcId: number) => void;
  onConnExit: (rt: Runtime, conn: AcpConn, code: number | null, signal: NodeJS.Signals | null) => void;
  scheduleIdle: (rt: Runtime) => void;
  systemPromptFor: (project: { id: string; name: string; path: string }, sessionId: string) => Array<{ type: "text"; text: string }>;
  getRuntime: (sessionId: string) => Runtime | undefined;
  clearIdle: (rt: Runtime) => void;
  clearCancel: (rt: Runtime) => void;
  armCancelGrace: (rt: Runtime) => void;
  isCurrentRuntime: (rt: Runtime) => boolean;
  dropRuntime: (sessionId: string) => void;
  resolvePendingPermissions: (rt: Runtime) => void;
  failOpenTools: (rt: Runtime, reason: string) => void;
  isRuntimeBusy: (sessionId: string) => boolean;
};

export type EngineHost = Pick<
  EngineContext,
  | "store"
  | "fxPath"
  | "idleMs"
  | "cancelGraceMs"
  | "steerTimeoutMs"
  | "runtimes"
  | "closingSessions"
  | "gateQueues"
  | "isDisposed"
  | "setDisposed"
  | "tick"
  | "emit"
  | "eventsFor"
  | "runtimeFor"
  | "ensureRuntime"
  | "spawnRuntime"
  | "finishBrokenTurn"
  | "finishTurn"
  | "startAutonomyTurn"
  | "applyConfig"
  | "finishFsWriteTool"
  | "performFsWrite"
  | "cancel"
  | "onNotification"
  | "onToolUpdate"
  | "onRequest"
  | "onConnExit"
>;

export type ConnectionCtx = Pick<
  EngineContext,
  | "store"
  | "fxPath"
  | "isDisposed"
  | "closingSessions"
  | "scheduleIdle"
  | "systemPromptFor"
  | "applyConfig"
  | "onNotification"
  | "onRequest"
  | "onConnExit"
  | "emit"
>;

/** Narrower than EngineContext: lifecycle only stops a broken turn as idle or error. */
export type LifecycleCtx = Pick<
  EngineContext,
  "store" | "runtimes" | "closingSessions" | "fxPath" | "isDisposed" | "setDisposed" | "emit" | "cancel"
> & {
  finishBrokenTurn: (rt: Runtime, stopReason: string, status: "idle" | "error") => void;
};

export type NotificationCtx = Pick<EngineContext, "store" | "emit" | "onToolUpdate" | "applyConfig">;

export type OperationsCtx = Pick<
  EngineContext,
  | "store"
  | "emit"
  | "isDisposed"
  | "tick"
  | "ensureRuntime"
  | "getRuntime"
  | "steerTimeoutMs"
  | "clearIdle"
  | "clearCancel"
  | "scheduleIdle"
  | "applyConfig"
  | "finishTurn"
  | "finishFsWriteTool"
  | "armCancelGrace"
  | "startAutonomyTurn"
>;

export type PermissionCtx = Pick<EngineContext, "store" | "emit" | "getRuntime" | "performFsWrite" | "finishFsWriteTool" | "isDisposed" | "tick">;

export type RequestCtx = Pick<EngineContext, "store" | "emit" | "performFsWrite" | "tick">;

export type RuntimeCtx = Pick<
  EngineContext,
  "store" | "isDisposed" | "idleMs" | "cancelGraceMs" | "emit" | "isCurrentRuntime" | "finishBrokenTurn"
>;

export type SessionCtx = Pick<
  EngineContext,
  | "store"
  | "closingSessions"
  | "tick"
  | "runtimeFor"
  | "dropRuntime"
  | "spawnRuntime"
  | "scheduleIdle"
  | "isDisposed"
  | "emit"
>;

export type ToolUpdateCtx = Pick<EngineContext, "store" | "tick" | "emit">;

export type TurnCtx = Pick<
  EngineContext,
  | "store"
  | "isDisposed"
  | "tick"
  | "emit"
  | "eventsFor"
  | "gateQueues"
  | "clearCancel"
  | "resolvePendingPermissions"
  | "failOpenTools"
  | "scheduleIdle"
  | "startAutonomyTurn"
>;

export type WriteCtx = Pick<EngineContext, "store" | "isDisposed" | "tick"> & Partial<Pick<EngineContext, "emit">>;

export type SnapshotCtx = Pick<EngineContext, "store" | "emit" | "isRuntimeBusy">;

export type EngineStateCtx = Pick<EngineContext, "store" | "fxPath"> & {
  fxVersion: string | null;
  fxReady: () => boolean;
};
