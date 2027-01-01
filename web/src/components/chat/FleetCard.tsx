// The helpers of one turn. While they work each has a row with what it does this moment; afterwards one line is enough.
import { memo, useState } from "react";
import { Check, ChevronRight, CircleSlash, X } from "lucide-react";
import { RankAvatar } from "@/components/avatar/RankAvatar";
import { Fold } from "@/components/ui/Fold";
import { useUi } from "@/app/ui";
import { withoutMarks } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { crewName } from "@/lib/people";
import { helperNow, helperTask } from "@/lib/run-view";
import { duration, plural, ticking } from "@/lib/tool-text";
import type { Helper } from "@/lib/types";
import { cn } from "@/lib/utils";

const ENDED = {
  done: [Check, "text-good", "Finished"],
  failed: [X, "text-bad", "Could not finish"],
  // Not a square: an empty one reads as a box to tick.
  stopped: [CircleSlash, "text-icon", "Was stopped"],
} as const;

/** How a helper stands: a mark once it is over, its own clock until then. */
export function HelperEnd({ helper, now }: { helper: Helper; now: number }) {
  if (helper.state === "working") return <span className="nums shrink-0 text-ink-3">{ticking(now - helper.startedAt)}</span>;
  const [Icon, color, word] = ENDED[helper.state];
  return <Icon className={"size-4 shrink-0 " + color} role="img" aria-label={word} />;
}

/** The first sentence of what it reported, in plain text; headings are not one. */
const reported = (report = ""): string => {
  const first = withoutMarks(report.replace(/^\s*#{1,6}\s.*$/gm, "")).split("\n")[0] ?? "";
  return /^.*?[.!?](?=\s|$)/.exec(first)?.[0] ?? first;
};
/** What it does this moment, and once it has ended what it found, or else its task. */
export const helperLine = (h: Helper): string => {
  if (h.state === "working") return helperNow(h);
  const what = reported(h.report) || helperTask(h), stands = ENDED[h.state][2];
  return !what ? stands : h.state === "failed" ? stands + ": " + what : what;
};
/** What it does is one line; what it found may take two. */
export const lineCut = (h: Helper): string => (h.state === "working" ? "block truncate" : "line-clamp-2 break-words");
/** The line of a helper that is open: how it stands. Its task is just below. */
export const helperStands = (h: Helper): string => (h.state === "working" ? h.doing || "At work" : ENDED[h.state][2]);

function headline(helpers: Helper[], working: number): string {
  if (working) return working === helpers.length ? plural(working, "helper") + " at work" : working + " of " + helpers.length + " helpers at work";
  const left = helpers.filter((h) => h.state !== "done").length;
  if (left === helpers.length) return plural(left, "helper") + " did not finish";
  return plural(helpers.length, "helper") + (left ? ", " + left + " did not finish" : " finished");
}

/** `past`: he has sent a message since. Open while they work, it stays so until then; found later it is folded. */
export const FleetCard = memo(function FleetCard({ helpers, past }: { helpers: Helper[]; past: boolean }) {
  const { showHelper } = useUi();
  const working = helpers.filter((h) => h.state === "working").length;
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [stays, setStays] = useState(working > 0);
  const [sent, setSent] = useState(past);
  if (sent !== past) {
    setSent(past);
    if (past) {
      setStays(false);
      setChosen(null);
    }
  } else if (working && !stays) setStays(true);
  const open = chosen ?? (working > 0 || stays);
  const now = useNow(working > 0);
  const began = Math.min(...helpers.map((h) => h.startedAt));
  const took = (working ? now : Math.max(...helpers.map((h) => h.endedAt ?? h.startedAt))) - began;

  return (
    <section aria-label="Fleet" className="card overflow-hidden">
      <button type="button" aria-expanded={open} onClick={() => setChosen(!open)} className="row min-h-12 rounded-none px-4 pointer-fine:hover:bg-board">
        {!open && (
          <span className="flex shrink-0 -space-x-1.5">
            {helpers.slice(0, 5).map((h) => <RankAvatar key={h.id} name={h.name} role={h.role} />)}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate font-medium">{headline(helpers, working)}</span>
        {took >= 1000 && <span className="nums text-ink-3">{working ? ticking(took) : duration(took)}</span>}
        <ChevronRight className={cn("size-4 shrink-0 text-icon transition-transform duration-(--press)", open && "rotate-90")} aria-hidden="true" />
      </button>
      <Fold open={open}>{() => (
        <ul className="border-t border-hairline p-1.5">
          {helpers.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => showHelper(h.id)} className="row min-h-13 gap-3 px-2.5 py-1.5">
                <RankAvatar name={h.name} role={h.role} working={h.state === "working"} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{crewName(h.name)}</span>
                  <span className={lineCut(h) + " text-meta text-ink-2"}>{helperLine(h)}</span>
                </span>
                <HelperEnd helper={h} now={now} />
              </button>
            </li>
          ))}
        </ul>
      )}</Fold>
    </section>
  );
});