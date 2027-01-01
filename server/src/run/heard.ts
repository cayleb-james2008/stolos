// Which of his words no engine is known to have. They go along with his next message, so nothing he says is lost.
import type { FleetEvent, PromptImage } from "../types.ts";

/** A message of his for a later one to bring along: a picture stays behind. */
export const retold = (message: string, images: PromptImage[] = []): string => message + (images.length ? "\n(There was a picture with it. Ask for it again if you need it.)" : "");

/** Such words as the next message carries them. */
export const alongWith = (words: string[]): string | null =>
  words.length ? ["[Stolos, not the user] Before this the user also wrote what follows. The work ended then, and it may not have reached you:", ...words].join("\n\n") : null;

const lastEnd = (log: FleetEvent[]) => log.findLast((e) => e.type === "turn.ended")?.data;

/** What was left of them when the last turn ended. */
export const unheardIn = (log: FleetEvent[]): string[] => (lastEnd(log)?.unheard ?? []) as string[];

/** What the end of a turn notes about them. `flagged`: the model service turned them down for what they say. Turned down
 *  like that twice in a row they stay behind: they may be the reason, and would stand in the way of all that follows. */
export function leftOver(log: FleetEvent[], words: string[], flagged: boolean): { unheard?: string[]; flagged?: true } {
  const twice = flagged && lastEnd(log)?.flagged ? unheardIn(log) : [];
  const unheard = words.filter((one) => !twice.includes(one));
  return { ...(unheard.length ? { unheard } : {}), ...(flagged ? { flagged } : {}) };
}

/** The additions that are not to be counted: those that went out again as his next message after Stop, which
 *  counts once, as that; and those he took back. */
const spent = (log: Array<{ type: string; data: Record<string, unknown> }>): Set<string> =>
  new Set(log.flatMap((e) => (e.type === "user.message" ? ((e.data.again as string[] | undefined) ?? []) : e.type === "turn.withdrawn" ? [String(e.data.id)] : [])));

export function once<E extends { type: string; data: Record<string, unknown> }>(log: E[]): E[] {
  const gone = spent(log);
  return gone.size ? log.filter((e) => e.type !== "turn.steered" || !gone.has(String(e.data.id))) : log;
}

/** What he added and no engine has been said to have. */
export function untaken(log: FleetEvent[]): string[] {
  const had = spent(log);
  for (const e of log) if (e.type === "turn.taken") for (const id of e.data.ids as string[]) had.add(id);
  return log.flatMap((e) => (e.type === "turn.steered" && typeof e.data.id === "string" && !had.has(e.data.id) ? [e.data.id] : []));
}

/** The log breaks off in the middle of a turn. How much of it the engine still got is not known, so it is all of it. */
export function cutOff(log: FleetEvent[]): string[] {
  const from = log.findLastIndex((e) => e.type === "user.message");
  const said = once(log.slice(from)).filter((e) => e.type === "user.message" || e.type === "turn.steered");
  const carried = (log[from]?.data.carried as string[] | undefined) ?? [];
  const before = unheardIn(log.slice(0, from)).filter((words) => !carried.includes(words));
  return [...before, ...said.map(({ data }) => retold(String(data.text ?? ""), data.images as PromptImage[]))].filter(Boolean);
}
