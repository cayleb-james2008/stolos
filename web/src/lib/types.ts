export type ProjectRec = { id: string; path: string; name: string; addedAt: number };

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
  mode?: string;
  turns: number;
  lastStopReason?: string | null;
};

export type DiffLine = { t: "ctx" | "add" | "del" | "hunk"; text: string };

export type DiffPreview = {
  path: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
  truncated: boolean;
  created?: boolean;
  changed?: boolean;
};

export type PermissionOption = { optionId: string; name: string; kind: string };
export type PolicySource = "rattle" | "ts";
export type DoorClass = "reversible" | "one-way";

export type ToolState = {
  toolCallId: string;
  name?: string;
  title?: string;
  kind?: string;
  status: string;
  rawInput?: unknown;
  rawOutput?: unknown;
  content?: unknown[];
  locations?: unknown[];
  diff?: DiffPreview | null;
  meta?: Record<string, unknown>;
};

export type ReceiptCheck = { command: string; exitCode: number | null; passed: boolean; at: number; outputTail?: string; toolCallId?: string; eventSeq?: number; approvalEventSeq?: number; approval?: string; doorClass?: string; doorReason?: string };
export type ReceiptEdit = { path: string | null; at: number; toolCallId?: string; kind?: string; eventSeq?: number; approvalEventSeq?: number; approval?: string; doorClass?: string; doorReason?: string };
export type DoneContractEvidence = { kind: "check"; command: string } | { kind: "artifact"; path: string };
export type DoneContractState = "pass" | "fail" | "error" | "exists" | "absent" | "missing";
export type DoneContractResult = { state: DoneContractState; exitCode: number | null; at: number | null; detail?: string; eventSeq?: number };
export type DoneContractCriterion = {
  criterion: string;
  evidence: DoneContractEvidence;
  baseline?: DoneContractResult;
  result?: DoneContractResult;
};
export type DoneContract = { request: string; criteria: DoneContractCriterion[]; recordedAt: number; invalid?: string; evidenceEventIds?: number[] };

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

export type ReceiptReadOnly = {
  command: string;
  rule: string;
  at: number;
  approval?: string;
  doorClass?: string;
  doorReason?: string;
  exitCode?: number | null;
  outcome?: string;
};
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
  files: string[];
  notRestorable: TurnUndoNotRestored[];
  result?: TurnUndoResult;
};

export type PolicyDecision = {
  source: PolicySource;
  policyHash?: string;
  requestId?: string;
  at: number;
};

export type FleetEvent = { seq: number; at: number; sessionId?: string; type: string; data: any };

export type PromptImage = { mimeType: string; data: string; name?: string };

export type SnapshotMeta = {
  id: string;
  sessionId: string;
  path: string;
  existed: boolean;
  at: number;
  turnId?: string;
  toolCallId?: string;
  kind?: string;
  size: number;
};

export type ConfigOption = {
  id: string;
  name: string;
  category?: string;
  description?: string;
  type: string;
  currentValue?: string;
  options?: Array<{ value: string; name: string; description?: string; meta?: unknown }>;
};

export type SkillInfo = { name: string; description: string; path: string };

export type MethodStep = { id: string; label: string; hint: string };

export type CoreInfo = { path: string; exists: boolean; hash?: string };

export type VaultSettings = {
  vaultPath: string;
  defaultVaultPath: string;
  source: "setting" | "env" | "default";
};

export type AppState = {
  app: { name: string; version: string };
  projects: ProjectRec[];
  sessions: SessionRec[];
  method: { steps: MethodStep[] };
  settings: VaultSettings;
  skills: SkillInfo[];
  core: CoreInfo;
  fx: { path: string; version?: string | null; ready?: boolean };
  dataDir: string;
  home?: string;
  server: { host: string; port: number };
};
