import type { AcpConn } from "./acp.ts";
import type { PermissionWaiter } from "./tools.ts";
import type { ConfigOption, ReceiptCheck, ReceiptEdit, ToolState } from "./types.ts";

export type TurnRuntime = {
  id: string;
  startedAt: number;
  edits: ReceiptEdit[];
  checks: ReceiptCheck[];
  done: boolean;
  sessionId: string;
};

export type Runtime = {
  sessionId: string;
  conn: AcpConn | null;
  connecting: Promise<void> | null;
  fxSessionId: string | null;
  capabilities: any;
  configOptions: ConfigOption[];
  commands: Array<{ name: string; description?: string }>;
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
  snapshotKeys: Set<string>;
};
