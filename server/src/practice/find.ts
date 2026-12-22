// Is there a correction to learn from in a session? Read from its events alone.
import type { FleetEvent } from "../types.ts";
import type { FileChange } from "../snapshots.ts";

/** A later message of his: its number (the first request is 1), the files before and after it, what it changed
 *  and what the agent then said. */
export type Later = { n: number; said: string; files: string[]; from: string; to: string; reply: string };
export type Candidate = {
  /** His first request. */
  asked: string;
  /** What the agent said when it had done that. */
  reply: string;
  /** Snapshots: before the first request, after it, and after his last message. */
  before: string;
  firstEnd: string;
  after: string;
  later: Later[];
  /** How long the first request took. */
  seconds: number;
};

/** A longer first request is not repeated. */
export const MAX_ASKED = 6000;

type Seen = { id: string; said: string; pictures: boolean; reply: string; from?: string; to?: string; files: string[]; shared: boolean; ended: boolean; started: number; done: number };

function turnsOf(events: FleetEvent[]): Seen[] {
  const turns: Seen[] = [];
  for (const { type, data, at } of events) {
    if (type === "user.message") {
      turns.push({ id: String(data.turnId), said: String(data.text ?? ""), pictures: Array.isArray(data.images) && data.images.length > 0, reply: "", files: [], shared: false, ended: false, started: at, done: at });
      continue;
    }
    const turn = turns.at(-1);
    if (!turn) continue;
    if (type === "turn.steered") turn.said += "\n(added while it worked) " + String(data.text ?? "");
    else if (type === "message.delta" && data.role === "agent") turn.reply += String(data.text ?? "");
    else if (type === "changes" && data.turnId === turn.id) {
      turn.from = String(data.from);
      turn.to = String(data.to);
      turn.files = (data.files as FileChange[]).map((f) => f.path);
      turn.shared = Boolean(data.shared);
    } else if (type === "turn.ended" && data.turnId === turn.id) {
      turn.ended = data.stopReason === "end_turn";
      turn.done = at;
    }
  }
  return turns;
}

export function find(events: FleetEvent[]): Candidate | null {
  const turns = turnsOf(events);
  const [first, ...rest] = turns;
  // An undone turn still has its "changes" event, so it counts as one that changed files.
  const changed = (t: Seen) => t.ended && t.files.length > 0;
  if (!first || !changed(first) || !rest.some(changed)) return null;
  // Its snapshots also hold what another run did at the same time.
  if (turns.some((t) => t.shared)) return null;
  if (first.pictures || first.said.length > MAX_ASKED || first.said.startsWith("/")) return null;
  let at = first.to!;
  const later = rest.map((turn, i) => {
    const from = turn.from ?? at;
    at = turn.to ?? at;
    return { n: i + 2, said: turn.said, files: turn.files, from, to: at, reply: turn.reply };
  });
  return { asked: first.said.split("\n(added while it worked) ")[0]!, reply: first.reply, before: first.from!, firstEnd: first.to!, after: at, later, seconds: (first.done - first.started) / 1000 };
}
