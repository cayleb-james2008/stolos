// Shared per-session JSONL swarm board + Fleet-sidecar-compatible member snapshot.
import fs from "node:fs";
import path from "node:path";
import type { SwarmPost } from "../types.ts";
import { ensurePrivateDir, writePrivateFileSync } from "../util.ts";
import type { RunHooks } from "./hooks.ts";
import { fireHook } from "./hooks.ts";

export type SwarmMember = {
  name: string;
  role: string;
  state: "working" | "waiting" | "done" | "failed" | "stopped";
  model?: string;
  worktree?: string;
  lastPost?: number;
  updatedAt: number;
};

export type BoardPost = SwarmPost & {
  kind?: "claim" | "update" | "done" | "review" | "handoff" | "wrapup";
};

export type BoardSnapshot = {
  version: 1;
  sessionId: string;
  head: number;
  updatedAt: number;
  members: Record<string, SwarmMember>;
};

const SAFE_ID = /^[A-Za-z0-9._-]+$/;

function safeSession(sessionId: string): string {
  if (!SAFE_ID.test(sessionId)) throw new Error("Invalid session id for swarm board");
  return sessionId;
}

export class SwarmBoard {
  readonly dataDir: string;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
  }

  private dir(sessionId: string): string {
    return path.join(this.dataDir, "swarms", safeSession(sessionId));
  }

  boardPath(sessionId: string): string {
    return path.join(this.dir(sessionId), "board.jsonl");
  }

  membersPath(sessionId: string): string {
    return path.join(this.dir(sessionId), "members.json");
  }

  /** Read posts after `since` (oldest first), bounded by `limit`. */
  read(sessionId: string, since = 0, limit = 200): BoardPost[] {
    const file = this.boardPath(sessionId);
    if (!fs.existsSync(file)) return [];
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    const out: BoardPost[] = [];
    for (const line of lines) {
      try {
        const row = JSON.parse(line) as BoardPost;
        if (typeof row.seq === "number" && row.seq > since) out.push(row);
      } catch {
        // ignore torn trailing line
      }
    }
    return limit > 0 ? out.slice(-limit) : out;
  }

  private loadSnapshot(sessionId: string): BoardSnapshot {
    const file = this.membersPath(sessionId);
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as BoardSnapshot;
      if (raw && raw.version === 1 && raw.members && typeof raw.members === "object") return raw;
    } catch {
      // fresh snapshot below
    }
    const existing = this.read(sessionId, 0, 0);
    return {
      version: 1,
      sessionId,
      head: existing.at(-1)?.seq ?? 0,
      updatedAt: Date.now(),
      members: {},
    };
  }

  private saveSnapshot(sessionId: string, snap: BoardSnapshot): void {
    const folder = this.dir(sessionId);
    ensurePrivateDir(folder);
    snap.updatedAt = Date.now();
    const tmp = this.membersPath(sessionId) + ".tmp-" + process.pid;
    writePrivateFileSync(tmp, JSON.stringify(snap, null, 2) + "\n");
    fs.renameSync(tmp, this.membersPath(sessionId));
  }

  /** Append one post to the session board, mirror to Fleet-compatible members.json, and notify SSE/hooks. */
  post(
    sessionId: string,
    input: {
      agent: string;
      text: string;
      role?: string;
      model?: string;
      kind?: BoardPost["kind"];
      worktree?: string;
    },
    opts: { emit?: (type: string, data: Record<string, unknown>) => void; hooks?: RunHooks } = {},
  ): BoardPost {
    const agent = input.agent.trim().slice(0, 60);
    const text = input.text.trim().slice(0, 8000);
    if (!agent || !text) throw new Error("Swarm post requires agent and text");
    const folder = this.dir(sessionId);
    ensurePrivateDir(folder);

    const snap = this.loadSnapshot(sessionId);
    const seq = snap.head + 1;
    const at = Date.now();
    const entry: BoardPost = {
      seq,
      at,
      agent,
      text,
      ...(input.role ? { role: input.role } : {}),
      ...(input.model ? { model: input.model } : {}),
      ...(input.kind ? { kind: input.kind } : {}),
    };

    fs.appendFileSync(this.boardPath(sessionId), JSON.stringify(entry) + "\n", { encoding: "utf8", mode: 0o600 });
    snap.head = seq;
    const prev = snap.members[agent];
    snap.members[agent] = {
      name: agent,
      role: input.role || prev?.role || "helper",
      state: input.kind === "done" ? "done" : prev?.state || "working",
      ...(input.model || prev?.model ? { model: input.model || prev?.model } : {}),
      ...(input.worktree || prev?.worktree ? { worktree: input.worktree || prev?.worktree } : {}),
      lastPost: seq,
      updatedAt: at,
    };
    this.saveSnapshot(sessionId, snap);

    opts.emit?.("swarm.post", entry as unknown as Record<string, unknown>);
    if (opts.hooks) fireHook(() => opts.hooks!.onSwarmEvent(sessionId, entry));
    return entry;
  }

  /** Record or update a member's state/model/worktree in the Fleet-compatible roster snapshot. */
  upsertMember(
    sessionId: string,
    member: Omit<SwarmMember, "updatedAt"> & { updatedAt?: number },
  ): SwarmMember {
    const snap = this.loadSnapshot(sessionId);
    const prev = snap.members[member.name];
    const next: SwarmMember = {
      ...prev,
      ...member,
      updatedAt: member.updatedAt ?? Date.now(),
    };
    snap.members[member.name] = next;
    this.saveSnapshot(sessionId, snap);
    return next;
  }

  roster(sessionId: string): SwarmMember[] {
    return Object.values(this.loadSnapshot(sessionId).members).sort((a, b) => a.name.localeCompare(b.name));
  }

  snapshot(sessionId: string, since = 0): { sessionId: string; head: number; posts: BoardPost[]; roster: SwarmMember[] } {
    const snap = this.loadSnapshot(sessionId);
    return {
      sessionId,
      head: snap.head,
      posts: this.read(sessionId, since),
      roster: Object.values(snap.members).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
}
