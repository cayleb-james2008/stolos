// What the side says of a run, from its recorded events. The panel in OpenCode says the same of the same chat.
import { firstWords, shortTick, titleOf, took, type Standing } from "../../../opencode/gui/side.ts";
import { STANDS } from "../../../opencode/gui/words.ts";
import { clock } from "./format.ts";
import type { RunState } from "./run-state.ts";
import { askedOf, pendingAsks, waitedIn, workedFor, workingHelpers } from "./run-view.ts";
import { ticking } from "./tool-text.ts";
import type { FileChange } from "./types.ts";

/** How it stands, since when or how long it took, and what its agent said last about what he asked for. `id`: where in the
 *  chat it said that. */
export function standsNow(s: RunState, now: number): { how: Standing["how"]; title: string; aside: string; said: string; id?: string } {
  const end = s.ends[0], works = s.running || workingHelpers(s).length > 0;
  const how = pendingAsks(s).length ? "waits" : works ? "works" : !end ? "new" : end.outcome === "interrupted" ? "stopped" : end.outcome === "failed" ? "failed" : "done";
  const from = s.items.findLastIndex((i) => i.kind === "you" && !i.steer);
  const answer = s.items.slice(from + 1).findLast((i) => i.kind === "agent" && i.text.trim());
  const text = answer?.kind === "agent" ? answer : undefined;
  const you = s.items[from], began = (you?.kind === "you" && you.at) || 0;
  const over = how === "done" || how === "stopped" || how === "failed";
  return {
    how, title: titleOf(how, s.plan.some((p) => p.state !== "done")) + (over && end?.at && how !== "failed" ? " " + clock(end.at) : ""),
    aside: s.running ? ticking(workedFor(s, now)) : over && end && began ? took(end.at - began - waitedIn(s.waits, began, end.at)) : "",
    said: text ? firstWords(text.text) : "", id: text?.id,
  };
}

/** What the steps of his last request have changed so far, the newest first, and where in the chat each was changed last. */
export function changedSoFar(s: RunState): { file: FileChange; id: string }[] {
  const from = s.items.findLastIndex((i) => i.kind === "you" && !i.steer);
  const all = new Map<string, { file: FileChange; id: string }>();
  for (const item of s.items.slice(from + 1)) {
    for (const { diff, status } of item.kind === "work" ? item.steps : []) {
      if (!diff || status !== "completed") continue;
      const had = all.get(diff.path)?.file;
      all.delete(diff.path);
      all.set(diff.path, { id: item.id, file: { path: diff.path, status: had?.status ?? (diff.created ? "added" : "changed"), added: (had?.added ?? 0) + diff.additions, removed: (had?.removed ?? 0) + diff.deletions, binary: false, size: 0 } });
    }
  }
  return [...all.values()].reverse();
}

const MOST = 12;
/** The pictures of a run, newest first. */
export const picturesOf = (s: RunState): { name: string; at: number }[] =>
  s.items.flatMap((i) => (i.kind === "work" ? (i.pictures ?? []).map((name) => ({ name, at: i.endedAt })) : [])).reverse().slice(0, MOST);

/** `id`: his words in the chat, when a click can bring them up. `note`: what is wrong with it. */
export type ToDo = { text: string; full: string; note: string; doing: boolean; id?: string };
export function toDoOf(s: RunState): ToDo[] {
  const cut = s.asked ? [] : askedOf(s).filter((a) => a.stands === "stopped" || a.stands === "failed" || a.stands === "check");
  const open = s.plan.filter((p) => p.state !== "done").sort((a, b) => Number(b.state === "doing") - Number(a.state === "doing"));
  return [
    ...cut.map((a) => ({ text: a.text, full: a.text, note: STANDS[a.stands], doing: false, id: a.id })),
    ...open.map((p) => ({ text: shortTick(p.text), full: p.text, note: "", doing: p.state === "doing" })),
  ];
}