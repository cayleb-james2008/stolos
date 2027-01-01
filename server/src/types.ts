export type ProjectRec = {
  id: string;
  path: string;
  name: string;
  addedAt: number;
  /** A throwaway copy for practice: the screen never hears of it. */
  hidden?: true;
  /** In the list only for the chats he has there in OpenCode. */
  guest?: true;
  /** A run's own empty folder when no project fits: shown as "No project", not in the project list. */
  noProject?: true;
};

export type EngineKind = "fx" | "claude" | "opencode" | "codex" | "pi" | "gemini";

export type IntakeSpec = {
  goal: string;
  qualityBar: string;
  checks: string[];
  verification: string;
  ossBaseline?: string;
};

export type SwarmPost = {
  seq: number;
  at: number;
  agent: string;
  text: string;
  role?: string;
  model?: string;
};

export type QuotaMeter = {
  label: string;
  percent: number;
  resetsAt: string;
};

export type SessionStatus = "idle" | "running" | "attention" | "done" | "error";

export type SessionRec = {
  id: string;
  projectId: string;
  /** The engine's own saved conversation, and which engine saved it when that was not fx. */
  fxSessionId: string | null;
  savedBy?: EngineKind;
  /** Preferred engine backend for this run. */
  engine?: EngineKind;
  /** That engine has not been told yet what was said here before it took over. */
  untold?: true;
  title: string;
  /** He gave the title himself; fx's never replaces it. */
  titleLocked?: true;
  createdAt: number;
  updatedAt: number;
  status: SessionStatus;
  model?: string;
  provider?: string;
  mode?: "ask" | "auto" | "full-access" | string;
  /** The model service and effort he picked for this run. */
  connection?: string;
  effort?: string;
  /** What he picked while it worked: from his next message. */
  next?: { connection?: string; model?: string; effort?: string };
  turns: number;
  hidden?: true;
  /** It lives in his OpenCode (opencode/chats.ts): this is only its row in the list. */
  inOpenCode?: true;
  /** He began that chat here. */
  mine?: true;
  /** A run with no project: its own empty folder in Stolos's data folder. */
  noProject?: true;
  /** A practice run: the rules it is given (and no others) and the project it practises for. */
  practice?: { rules: string[]; memoryOf: string; hide: string[]; bare?: true; form?: { kind: "lesson" | "check" | "skill" | "tool" | "role"; text: string; path: string } };
  lastStopReason?: string | null;
  /** Work ended in it that he has not opened it for since. */
  unseen?: boolean;
  /** Why what has ended is not done, in a few words: "stopped", "a check fails". */
  left?: string;
};

/** Whether his runs may use one of his tool servers. */
export type ToolUse = "ask" | "always" | "off";

export type State = {
  version: 1;
  projects: ProjectRec[];
  sessions: SessionRec[];
  settings?: {
    vaultPath?: string;
    practice?: boolean;
    intake?: boolean;
    codeMode?: boolean;
    notify?: boolean;
    model?: { connection: string; model: string; effort?: string };
    tools?: Record<string, ToolUse>;
    /** Folders he took off the list whose chats stay in OpenCode only. */
    away?: string[];
  };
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
  /** It did not run, for he said no, or something else first. */
  refused?: "no" | "words";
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

export type SkillInfo = { name: string; description: string; path: string };
export type CommandInfo = { name: string; description: string; path: string };

export type ConfigOption = {
  id: string;
  name: string;
  category?: string;
  description?: string;
  type: "select" | string;
  currentValue?: string;
  options?: Array<{ value: string; name: string; description?: string; meta?: unknown }>;
};
