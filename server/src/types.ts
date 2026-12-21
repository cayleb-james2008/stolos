export type ProjectRec = {
  id: string;
  path: string;
  name: string;
  addedAt: number;
};

export type SessionStatus = "idle" | "running" | "attention" | "done" | "error";

export type SessionRec = {
  id: string;
  projectId: string;
  fxSessionId: string | null;
  title: string;
  createdAt: number;
  updatedAt: number;
  status: SessionStatus;
  titleLocked?: boolean;
  model?: string;
  provider?: string;
  mode?: "ask" | "auto" | "full-access" | string;
  turns: number;
  lastStopReason?: string | null;
};

export type State = {
  version: 1;
  projects: ProjectRec[];
  sessions: SessionRec[];
  settings?: { vaultPath?: string };
};

export type DiffLine = { t: "ctx" | "add" | "del" | "hunk"; text: string };

export type DiffPreview = {
  path: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
  truncated: boolean;
  /** True when the file did not exist before this edit (a new empty file is still a change). */
  created?: boolean;
  /** False only when the file already existed and its text is unchanged by this edit. */
  changed?: boolean;
};

export type PermissionOption = {
  optionId: string;
  name: string;
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always" | string;
};

export type PolicySource = "rattle" | "ts";
export type DoorClass = "reversible" | "one-way" | "read-only";
export type PolicyAction = { kind: string; name: string; pathScope: "inside" | "outside" | "none"; target: string };

/** `permission.resolved` payload. Source/hash are optional so older stored records still parse. */
export type PermissionResolvedData = {
  requestId: string;
  optionId: string | null;
  cancelled: boolean;
  source?: PolicySource;
  policyHash?: string;
  doorClass?: DoorClass;
  doorReason?: string;
  approval?: string;
  batchGrantEventSeq?: number;
  recovered?: boolean;
};

export type ReceiptReadOnly = {
  command: string;
  rule: string;
  at: number;
  toolCallId?: string;
  approval?: string;
  doorClass?: string;
  doorReason?: string;
  exitCode?: number | null;
  outcome?: string;
  eventSeq?: number;
  approvalEventSeq?: number;
};

export type ToolState = {
  toolCallId: string;
  name?: string;
  title?: string;
  kind?: string;
  status: "pending" | "in_progress" | "completed" | "failed" | string;
  rawInput?: unknown;
  rawOutput?: unknown;
  content?: unknown[];
  locations?: unknown[];
  diff?: DiffPreview | null;
  meta?: Record<string, unknown>;
};

export type ReceiptCheck = {
  command: string;
  exitCode: number | null;
  passed: boolean;
  at: number;
  /** Failing test names and pass count from the check output; not part of the receipt. */
  failedTests?: string[];
  passedTests?: number;
  /** Tail of the check's real output, kept for repair prompts, receipts and proof detail. */
  outputTail?: string;
  toolCallId?: string;
  eventSeq?: number;
  approvalEventSeq?: number;
  approval?: string;
  doorClass?: string;
  doorReason?: string;
};

export type ReceiptStepFailure = { command: string; exitCode: number | null; outputTail: string };

export type ReceiptStep =
  | { kind: "continuation"; index: number; max: number; label: string; fromTurnId: string }
  | { kind: "repair"; attempt: number; max: number; fromTurnId: string; failure: ReceiptStepFailure };

export type ReceiptEdit = {
  path: string | null;
  at: number;
  toolCallId?: string;
  kind?: string;
  eventSeq?: number;
  approvalEventSeq?: number;
  approval?: string;
  doorClass?: string;
  doorReason?: string;
  exitCode?: number | null;
  outcome?: string;
  command?: string;
};

export type Receipt = {
  version: 1;
  turnId: string;
  startedAt: number;
  endedAt?: number;
  stopReason?: string;
  edits: ReceiptEdit[];
  checks: ReceiptCheck[];
  readOnly?: ReceiptReadOnly[];
  evidenceEventIds?: number[];
};

export type DoneContractEvidence = { kind: "check"; command: string } | { kind: "artifact"; path: string };

export type DoneContractState = "pass" | "fail" | "error" | "exists" | "absent" | "missing";

export type DoneContractResult = {
  state: DoneContractState;
  exitCode: number | null;
  at: number | null;
  detail?: string;
  eventSeq?: number;
};

export type DoneContractCriterion = {
  criterion: string;
  evidence: DoneContractEvidence;
  baseline?: DoneContractResult;
  result?: DoneContractResult;
};

export type DoneContract = {
  request: string;
  criteria: DoneContractCriterion[];
  recordedAt: number;
  invalid?: string;
  late?: boolean;
  evidenceEventIds?: number[];
};

export type GateVerdict =
  | "VERIFIED"
  | "UNPROVEN"
  | "NEEDS_CHECK"
  | "FAILED"
  | "CHECK_PASSED"
  | "CHECK_FAILED"
  | "NO_CHANGES"
  | "NOT VERIFIED"
  | "INCONCLUSIVE"
  | "DONE"
  | "RUNNING";

export type GateResult = {
  verdict: GateVerdict;
  source: "rattle" | "ts";
  coreHash?: string;
  summary: string;
  checks: ReceiptCheck[];
  edits: ReceiptEdit[];
  readOnly?: ReceiptReadOnly[];
  receiptText: string;
  at: number;
  done_contract?: DoneContract;
  evidenceEventIds?: number[];
  undo?: TurnUndoInfo;
};

export type FleetEvent = {
  seq: number;
  at: number;
  sessionId?: string;
  type: string;
  data: Record<string, unknown>;
};

export type PromptImage = {
  mimeType: string;
  data: string;
  name?: string;
};

export type SnapshotRec = {
  id: string;
  sessionId: string;
  path: string;
  existed: boolean;
  /** Previous file bytes, base64 (null when the file did not exist). */
  beforeBase64: string | null;
  size: number;
  at: number;
  turnId?: string;
  toolCallId?: string;
  kind?: string;
};

export type SnapshotMeta = Omit<SnapshotRec, "beforeBase64">;

export type TurnUndoNotRestored = { path: string; reason: string };

export type TurnUndoResult = {
  ok: boolean;
  status: "undone" | "partial";
  restored: string[];
  notRestored: TurnUndoNotRestored[];
  summary: string;
  at: number;
};

export type TurnUndoInfo = {
  /** Workspace files this turn changed that can be restored (including files created by the turn). */
  files: string[];
  /** Changes named as impossible or unsafe to restore (for example outside the workspace). */
  notRestorable: TurnUndoNotRestored[];
  result?: TurnUndoResult;
};

export type TurnUndoFileRec = {
  path: string;
  existedBefore: boolean;
  beforeBase64: string | null;
  size: number;
  afterExisted: boolean;
  afterHash: string | null;
  afterSize: number;
  afterMtimeMs: number;
  mode: number;
};

export type TurnUndoDirRec = {
  path: string;
  existedBefore: boolean;
};

export type TurnUndoRec = {
  id: string;
  sessionId: string;
  turnId: string;
  at: number;
  files: TurnUndoFileRec[];
  dirs?: TurnUndoDirRec[];
  notRestorable: TurnUndoNotRestored[];
  result?: TurnUndoResult;
};

export type SkillInfo = { name: string; description: string; path: string };

export type ConfigOption = {
  id: string;
  name: string;
  category?: string;
  description?: string;
  type: "select" | string;
  currentValue?: string;
  options?: Array<{ value: string; name: string; description?: string; meta?: unknown }>;
};
