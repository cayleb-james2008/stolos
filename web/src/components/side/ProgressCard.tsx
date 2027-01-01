// How far it is, and how the checks went. The steps its agent takes next are listed, one line each; the boxes of a run page
// are mostly his own words, which he knows, so they wait behind a click. What is done is never listed: he was there.
import { useState } from "react";
import { Check, X } from "lucide-react";
import { useUi } from "@/app/ui";
import { Button } from "@/components/ui/Button";
import { Blocks, Chase } from "@/components/ui/Mark";
import { failsStill, planDone, workingHelpers } from "@/lib/run-view";
import { ifCut } from "../../../../opencode/gui/side.ts";
import { toDoOf } from "@/lib/side-view";
import type { RunState } from "@/lib/run-state";
import { cn } from "@/lib/utils";

const FEW = 5;
const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

export function ProgressCard({ run }: { run: RunState }) {
  const { find } = useUi();
  const [all, setAll] = useState(false);
  const rows = toDoOf(run), { plan } = run;
  if (!rows.length) return null;
  const over = !run.running && !workingHelpers(run).length, few = run.asked ? 0 : FEW;
  const title = plan.length ? "Progress" : "Not finished";
  return (
    <section aria-label={title} className="card space-y-3 p-4">
      <div className="flex items-baseline gap-3">
        <h3 className="min-w-0 flex-1 font-medium">{title}</h3>
        {plan.length > 0 && <span className="shrink-0 text-meta text-ink-3 tabular-nums">{planDone(plan)} of {plan.length} done</span>}
      </div>
      {plan.length > 1 && <Blocks plan={plan} over={over} />}
      {(all || few > 0) && <ul className="space-y-1.5">
        {(all ? rows : rows.slice(0, few)).map((row, i) => {
          const words = (
            <>
              <span className="grid h-5 w-4 shrink-0 place-items-center">
                {row.note ? <X className="size-4 text-bad" aria-hidden="true" /> : row.doing && !over ? <Chase label="Doing" /> : <span role="img" aria-label="To do" className="size-2 rounded-[2px] border border-icon" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block break-words", all ? "line-clamp-4" : "truncate")}>{row.text}</span>
                {row.note && <span className="block text-meta text-ink-2">{sentence(row.note)}</span>}
              </span>
            </>
          );
          return (
            <li key={i} title={ifCut(row.full)}>
              {row.id
                ? <button type="button" onClick={() => find({ id: row.id! })} className="row -mx-2.5 w-[calc(100%+1.25rem)] items-start gap-2.5 px-2.5 py-1">{words}</button>
                : <div className="flex items-start gap-2.5">{words}</div>}
            </li>
          );
        })}
      </ul>}
      {rows.length > few && <Button variant="ghost" size="sm" onClick={() => setAll(!all)} className="-mb-2 -ml-3">{all ? "Show less" : few ? "Show all " + rows.length : "Show the " + rows.length + " still open"}</Button>}
    </section>
  );
}

/** One line for each check; the command behind it shows on pointing. */
export function CheckLines({ run }: { run: RunState }) {
  const last = run.lastCheck && run.lastCheck.verdict !== "ran" ? [run.lastCheck] : [];
  const rows = [...failsStill(run), ...last];
  if (!rows.length) return null;
  return (
    <section aria-label="Checks" className="card space-y-2 px-4 py-3">
      {rows.map((c) => {
        const bad = c.verdict === "failed", Icon = bad ? X : Check;
        return (
          <p key={c.command} title={c.command} className="flex items-center gap-2.5">
            <Icon className={cn("size-4 shrink-0", bad ? "text-bad" : "text-good")} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{bad ? "A check fails" : "Last check passed"}</span>
            {c.detail && <span className="shrink-0 text-meta text-ink-3 tabular-nums">{c.detail}</span>}
          </p>
        );
      })}
    </section>
  );
}