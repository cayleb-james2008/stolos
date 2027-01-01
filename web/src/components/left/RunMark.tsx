// How a run stands, as a mark and in a word: in its row, on a group that is folded, and on the button of a list that is away.
import { Chase, Dot } from "@/components/ui/Mark";
import type { SessionRec } from "@/lib/types";
import { LEFT_MS } from "../../../../opencode/gui/parse.ts";
import { STANDS } from "../../../../opencode/gui/words.ts";

const WRONG: string[] = [STANDS.check, STANDS.failed];

/** Only what wants his eye gets a mark: one that finished has a dot until he opens it, one that is not done keeps a grey
 *  one for two days. */
export function RunMark({ status, unseen, left, updatedAt }: Pick<SessionRec, "status" | "unseen" | "left" | "updatedAt">) {
  if (status === "running") return <Chase label="Working" />;
  if (status === "attention") return <Dot tone="warn" label="Needs you" />;
  if (status === "error") return <Dot tone="bad" label="Failed" />;
  if (left) return Date.now() - updatedAt < LEFT_MS ? <Dot tone={unseen && WRONG.includes(left) ? "bad" : "quiet"} label={"Not finished: " + left} /> : null;
  return unseen ? <Dot tone="good" label="Finished" /> : null;
}

/** In the place of the time, while it stands still for him or ended without being done. */
export function inWords({ status, left, updatedAt }: Pick<SessionRec, "status" | "left" | "updatedAt">): [string, string] | null {
  if (status === "attention") return ["needs you", "text-warn"];
  if (status === "running") return null;
  const why = status === "error" ? STANDS.failed : left && Date.now() - updatedAt < LEFT_MS ? left : "";
  if (!why) return null;
  return why === STANDS.check ? ["check fails", "text-bad"] : why === STANDS.failed ? ["error", "text-bad"] : [why, "text-ink-2"];
}

/** The most urgent of these: one asks him, then one works, then one is over and not seen. */
const most = (runs: SessionRec[], openId: string | null) => {
  const over = runs.filter((r) => r.unseen && r.id !== openId);
  return runs.find((r) => r.status === "attention") ?? runs.find((r) => r.status === "running") ?? over.find((r) => r.status === "error") ?? over.find((r) => r.left) ?? over[0];
};
export function FoldedMark({ runs, openId }: { runs: SessionRec[]; openId: string | null }) {
  const one = most(runs, openId);
  return one ? <RunMark {...one} unseen /> : null;
}

/** On the button that brings the list: what wants him elsewhere. That something works there needs no eye of his. */
export function AwayMark({ runs, openId }: { runs: SessionRec[]; openId: string | null }) {
  return <span id="away" className="absolute top-1 right-1 grid"><FoldedMark runs={runs.filter((r) => r.id !== openId && r.status !== "running")} openId={openId} /></span>;
}
