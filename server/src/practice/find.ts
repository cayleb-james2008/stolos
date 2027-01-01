// Is there something to learn from in a session? Read from its events alone: a correction of any request in the
// run, or work that proved itself after a check failed and the same check later passed.
import type { FleetEvent } from "../types.ts";
import type { FileChange } from "../snapshots.ts";
import { once } from "../run/heard.ts";

/** A later message of his: its number (the first request is 1), the files before and after it, what it changed
 *  and what the agent then said. */
export type Later = { n: number; said: string; files: string[]; from: string; to: string; reply: string };
export type Candidate = {
  kind: "correction" | "repair";
  /** Message number of the request this lesson is for (1 is the first request). */
  turn: number;
  /** The request the agent worked on. */
  asked: string;
  /** What the agent said when it had done that (for a repair: when the check failed). */
  reply: string;
  /** Snapshots: before that request, after its first work, and after the correction or fix. */
  before: string;
  firstEnd: string;
  after: string;
  later: Later[];
  /** How long that request took. */
  seconds: number;
  /** A repair: what the agent said after it fixed the check. */
  fixedReply?: string;
  /** A repair: the check, what it said when it failed, and when it passed. */
  command?: string;
  failure?: string;
  passed?: string;
};

/** A longer request is not repeated. */
export const MAX_ASKED = 6000;

type Seen = { id: string; said: string; pictures: boolean; reply: string; from?: string; to?: string; files: string[]; shared: boolean; ended: boolean; started: number; done: number; replies: { at: number; text: string }[] };
type Check = { at: number; turn: number; command: string; state: string; line: string; tail: string; from?: string; to?: string; when: string };

function turnsOf(events: FleetEvent[]): { turns: Seen[]; checks: Check[]; agent: { turn: number; at: number; text: string }[] } {
  const turns: Seen[] = [];
  const checks: Check[] = [];
  const agent: { turn: number; at: number; text: string }[] = [];
  let at = 0;
  for (const { type, data, at: when } of once(events)) {
    if (type === "user.message") {
      turns.push({ id: String(data.turnId), said: String(data.text ?? ""), pictures: Array.isArray(data.images) && data.images.length > 0, reply: "", files: [], shared: false, ended: false, started: when, done: when, replies: [] });
      continue;
    }
    const turn = turns.at(-1);
    if (type === "check") {
      const state = String(data.state ?? "");
      if ((state === "passed" || state === "failed") && typeof data.command === "string" && data.when !== "before" && data.when !== "old-tests") {
        checks.push({
          at: typeof data.at === "number" ? data.at : when, turn: Math.max(0, turns.length - 1), command: data.command.trim().replace(/\s+/g, " "),
          state, line: String(data.line ?? ""), tail: String(data.tail ?? "").slice(-1200),
          ...(typeof data.from === "string" ? { from: data.from } : {}),
          ...(typeof data.to === "string" ? { to: data.to } : {}),
          when: String(data.when ?? ""),
        });
      }
      continue;
    }
    if (!turn) continue;
    if (type === "turn.steered") turn.said += "\n(added while it worked) " + String(data.text ?? "");
    else if (type === "message.delta" && data.role === "agent") {
      const text = String(data.text ?? "");
      turn.reply += text;
      turn.replies.push({ at: when, text });
      agent.push({ turn: turns.length - 1, at: when, text });
    } else if (type === "changes" && data.turnId === turn.id) {
      turn.from = String(data.from);
      turn.to = String(data.to);
      turn.files = (data.files as FileChange[]).map((f) => f.path);
      turn.shared = Boolean(data.shared);
    } else if (type === "turn.ended" && data.turnId === turn.id) {
      turn.ended = data.stopReason === "end_turn";
      turn.done = when;
      at = Math.max(at, when);
    }
  }
  return { turns, checks, agent };
}

const valid = (t: Seen) => !t.pictures && t.said.length <= MAX_ASKED && !t.said.startsWith("/");

/** Every request in the run that has later work to compare it with, newest first. */
export function findAll(events: FleetEvent[]): Candidate[] {
  const { turns, checks, agent } = turnsOf(events);
  // Snapshots also hold what another run did at the same time.
  if (turns.some((t) => t.shared)) return [];
  // An undone turn still has its "changes" event, so it counts as one that changed files.
  const changed = (t: Seen) => t.ended && t.files.length > 0;
  const out: Candidate[] = [];

  // A correction of any request, not only the first. Newest request first.
  for (let i = 0; i < turns.length - 1; i++) {
    const base = turns[i]!;
    if (!changed(base) || !valid(base)) continue;
    if (!turns.slice(i + 1).some(changed)) continue;
    const rest = turns.slice(i + 1);
    let at = base.to!;
    const later = rest.map((turn, j) => {
      const from = turn.from ?? at;
      at = turn.to ?? at;
      return { n: i + j + 2, said: turn.said, files: turn.files, from, to: at, reply: turn.reply };
    });
    out.push({
      kind: "correction", turn: i + 1, asked: base.said.split("\n(added while it worked) ")[0]!, reply: base.reply,
      before: base.from!, firstEnd: base.to!, after: at, later, seconds: (base.done - base.started) / 1000,
    });
  }

  // Work that proved itself: a check failed, the agent fixed it, the same check passed.
  const failed = new Map<string, Check>();
  for (const check of checks) {
    if (check.state === "failed") {
      failed.set(check.command, check);
      continue;
    }
    const fail = failed.get(check.command);
    if (!fail) continue;
    failed.delete(check.command);
    const base = turns[fail.turn];
    const passTurn = turns[check.turn];
    if (!base || !base.ended || !valid(base)) continue;
    if (!passTurn || check.turn < fail.turn) continue;
    const before = base.from;
    // Within one turn only the snapshots on the check events tell the failed files from the fixed ones.
    const firstEnd = fail.to ?? (passTurn !== base ? base.to : undefined);
    const after = check.to ?? passTurn.to;
    if (!before || !firstEnd || !after || firstEnd === after) continue;
    if (!turns.slice(fail.turn).some(changed)) continue;
    const broken = agent.filter((a) => a.turn === fail.turn && a.at <= fail.at).map((a) => a.text).join("") || base.reply;
    out.push({
      kind: "repair", turn: fail.turn + 1, asked: base.said.split("\n(added while it worked) ")[0]!, reply: broken || base.reply,
      before, firstEnd, after, later: [], seconds: (base.done - base.started) / 1000,
      fixedReply: passTurn.reply || base.reply, command: check.command,
      failure: [fail.line, fail.tail].filter(Boolean).join("\n"), passed: check.line,
    });
  }

  out.sort((a, b) => b.turn - a.turn || Number(b.kind === "repair") - Number(a.kind === "repair"));
  return out;
}

/** The newest request with something to learn from it, or null. */
export function find(events: FleetEvent[]): Candidate | null {
  return findAll(events)[0] ?? null;
}
