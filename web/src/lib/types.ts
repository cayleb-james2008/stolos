// What the server sends: server/src/types.ts, run/*.ts, routes/*.ts and connections.ts.

export type EngineKind = "fx" | "claude" | "opencode" | "codex" | "pi" | "gemini";
/** The tabs of the side beside the chat. */
export type SideTab = "fleet" | "changes" | "files" | "preview" | "terminal" | "memory";
export type IntakeSpec = { goal: string; qualityBar: string; checks: string[]; verification: string; ossBaseline?: string };
export type SwarmPost = { seq: number; at: number; agent: string; text: string; role?: string; model?: string };
export type QuotaMeter = { label: string; percent: number; resetsAt: string };

export type ProjectRec = { id: string; path: string; name: string; addedAt: number; guest?: true };
export type SessionStatus = "idle" | "running" | "attention" | "done" | "error";
export type SessionRec = {
  id: string;
  projectId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  status: SessionStatus;
  engine?: EngineKind;
  model?: string;
  provider?: string;
  mode?: string;
  connection?: ConnectionId;
  effort?: string;
  /** What he picked while it worked: from his next message. */
  next?: { connection?: ConnectionId; model?: string; effort?: string };
  turns: number;
  /** It lives in his OpenCode, and shows there too. */
  inOpenCode?: true;
  /** A run with no project: shown under "No project". */
  noProject?: true;
  lastStopReason?: string | null;
  /** Work ended in it that he has not opened it for since. */
  unseen?: boolean;
  /** Why what has ended is not done, in a few words. */
  left?: string;
};

/** [times right, times tried] */
export type Right = [number, number];
/** A rule drawn from one of his corrections, with what was measured. No project: it holds everywhere. */
export type Rule = {
  id: string;
  text: string;
  projectId: string | null;
  /** The coach thinks it holds everywhere; that is his to say. */
  everywhere?: "suggested";
  from: { sessionId: string; title: string; asked: string; said: string };
  right: { with: Right; without: Right };
  at: number;
  /** The model the score was measured on. */
  model?: string;
  /** Strength: rises on a good use, falls on a wrong use or a long rest. */
  weight?: number;
  /** A model change to try it again on before it is trusted again. */
  staleFor?: { connection?: string; model: string };
  /** Projects where it was proved on real jobs. Proved in two, it holds in every project. */
  provedIn?: { projectId: string; name: string }[];
  /** The smaller thing that holds it, when it is no longer a line in the agent's message. */
  form?: "lesson" | "check" | "skill" | "tool" | "role";
  /** Where that check, skill, tool or role lives in the project. */
  formPath?: string;
};
/** A lesson that is no longer active, with the reason, shown where it was listed. */
export type Retired = {
  id: string;
  text: string;
  projectId: string | null;
  model?: string;
  how: "faded" | "dropped";
  reason: string;
  at: number;
};
export type Learned = {
  rules: Rule[];
  retired?: Retired[];
  practising: { title: string } | null;
  today?: { sessions: number; tokens: number };
  last?: { at: number; line: string } | null;
  evolution?: { active: number; promoted: number; lastRunAt?: number; manifestSha?: string };
};

export type AppState = {
  app: { name: string; version: string };
  projects: ProjectRec[];
  sessions: SessionRec[];
  settings: {
    vaultPath: string;
    defaultVaultPath: string;
    source: string;
    model: { connection: ConnectionId; model: string; effort?: string } | null;
    practice?: boolean;
    intake?: boolean;
    codeMode?: boolean;
    notify?: boolean;
  };
  home?: string;
  learned?: Learned;
};

export type FleetEvent = { seq: number; at: number; sessionId?: string; type: string; data: any };
export type PromptImage = { mimeType: string; data: string; name?: string };

export type ConfigOption = {
  id: string;
  name: string;
  category?: string;
  type: string;
  currentValue?: string;
  options?: Array<{ value: string; name: string; description?: string }>;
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
export type FileChange = {
  path: string;
  status: "added" | "changed" | "deleted";
  added: number;
  removed: number;
  binary: boolean;
  size: number;
  /** Set on a file no snapshot holds: whether Undo has a copy, and what to say about it. */
  kept?: boolean;
  note?: string;
  /** Changed after Stolos had stopped: his own edit, which Undo leaves. */
  later?: true;
};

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
  /** It did not run, for he said no, or something else first. */
  refused?: "no" | "words";
};

export type PlanStep = { text: string; state: "todo" | "doing" | "done" };

export type Helper = {
  id: string;
  name: string;
  role: string;
  task: string;
  state: "working" | "done" | "failed" | "stopped";
  startedAt: number;
  endedAt?: number;
  doing?: string;
  report?: string;
  steps: number;
  /** It may work on after the answer that sent it out. */
  background?: boolean;
  /** It can be stopped by itself. */
  stops?: boolean;
  /** The model it runs on, by name, once the engine has said. */
  ran?: string;
  /** What he said to it with "to NAME:". `add` names what he added to running work, which he may take back. */
  said?: { text: string; add?: string }[];
};
/** One row of a helper's own log, already in plain words. */
export type HelperStep = { tool: string; text: string };
/** The last check a chat in OpenCode ran, and how it went. */
export type LastCheck = { command: string; verdict: "passed" | "failed" | "ran"; detail: string };
/** What the engine loaded from memory for this run. */
export type Memory = {
  project?: string;
  skills: number;
  notes: string[];
  indexStats?: { docs: number; ms: number };
};

/** A line the agent left for the next one. */
export type Noted = { text: string; where?: string };

export type AskOption = { id: string; label: string; tone: "primary" | "plain" | "danger"; text?: string; pick?: boolean };
export type Ask = {
  id: string;
  kind: "outside" | "edit" | "command" | "tool" | "question";
  from: string;
  title: string;
  detail?: string;
  command?: string;
  diff?: DiffPreview;
  options: AskOption[];
  freeText?: boolean;
  /** A helper asks that works on after the answer that sent it out. */
  background?: boolean;
  /** Since when it stands on the screen. */
  at?: number;
};
export type AskDone = { choice: string | null; text?: string; by: "you" | "stolos" };

export type Check = {
  id: string;
  turnId: string;
  command: string;
  /** "missing": the check's own program is not installed, so nothing was checked. */
  state: "running" | "passed" | "failed" | "timeout" | "missing";
  exit?: number | null;
  seconds?: number;
  line?: string;
  names?: string[];
  tail?: string;
  by: "agent" | "stolos";
  when: "after" | "before" | "old-tests";
  at: number;
};

export type Changes = { turnId: string; from: string; to: string; files: FileChange[] };

export type Word =
  | "VERIFIED" | "FAILED" | "FAILED_BEFORE" | "UNCHECKED"
  | "ANSWERED" | "CHECKED" | "CHECK_FAILED" | "STOPPED" | "BAD_FACTS";

export type UndoDone = { restored: string[]; kept: Array<{ path: string; why: string }> };
export type Result = {
  turnId: string;
  word: Word;
  line: string;
  source: "rattle" | "ts";
  seconds?: number;
  at: number;
  /** The core's own fingerprint, when it judged the turn. */
  hash?: string;
  undo: { ready: boolean; done?: UndoDone };
  /** Read from a log written before results existed: nothing to undo or re-check. */
  old?: boolean;
  oldCommand?: string;
  /** The plan's allowance is used up; `line` says which and when it resets. */
  limit?: boolean;
  /** Why it ended in an error or a stop with a cause, in plain words. */
  reason?: string;
  /** Only documents, pictures, sound or video changed: there was nothing to check. */
  noCode?: boolean;
  /** How many commands he approved ran on his computer. */
  outside?: number;
  /** Runs he let work in the folder at the same time, by title. */
  shared?: string[];
  /** The chat has said all of that already. The screen's own note. */
  sharedSaid?: boolean;
};

export type ToolUse = "ask" | "always" | "off";
export type ToolInfo = { name: string; title: string; use: ToolUse; tools: number | null; note?: string };

export type ModelInfo = { id: string; name: string; efforts: string[]; context: number | null; pictures: boolean; free: boolean };
export type ConnectionId =
  | "claude"
  | "chatgpt"
  | "opencode"
  | "opencode-go"
  | "openrouter"
  | "nvidia-nim"
  | "google"
  | "codex"
  | "pi"
  | "gemini";
export type ConnectionInfo = {
  id: ConnectionId;
  name: string;
  state: "ready" | "needs-key" | "signed-out" | "error";
  /** The program it runs on is not on this computer. */
  missing?: boolean;
  note?: string;
  models: ModelInfo[];
  usage?: QuotaMeter[];
  quota?: QuotaMeter[];
};

