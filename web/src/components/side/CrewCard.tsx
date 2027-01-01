// How the chat stands, in its own words, and who works on it.
import { RankAvatar, inferRank, RANK_META } from "@/components/avatar/RankAvatar";
import { HelperEnd, helperLine, helperStands, lineCut } from "@/components/chat/FleetCard";
import { Badge } from "@/components/ui/Badge";
import { Button, oneClick } from "@/components/ui/Button";
import { Fold } from "@/components/ui/Fold";
import { Blocks } from "@/components/ui/Mark";
import { useUi } from "@/app/ui";
import { useNow } from "@/lib/hooks";
import { crewName } from "@/lib/people";
import { crewOrder, liveLine, planDone, WAITING, workingHelpers } from "@/lib/run-view";
import { standsNow } from "@/lib/side-view";
import type { RunState } from "@/lib/run-state";
import type { Helper, PlanStep } from "@/lib/types";
import { cn } from "@/lib/utils";
import { HelperDetail } from "./HelperDetail.tsx";

const TONES = { waits: "text-warn", failed: "text-bad" } as Partial<Record<string, string>>;

/** How far the helpers are, at a glance: a block is filled once its helper is done. */
function HelperCount({ helpers }: { helpers: Helper[] }) {
  const { actions } = useUi();
  const steps: PlanStep[] = helpers.map((h) => ({ text: h.name, state: h.state === "done" ? "done" : "todo" }));
  const words = planDone(steps) + " of " + helpers.length + " helpers done";
  return (
    <div className="space-y-1.5 px-2.5 pt-2 pb-1.5">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <p className="text-meta text-ink-2">{words}</p>
        {helpers.some((h) => h.stops && h.state === "working") && <Button variant="ghost" size="sm" {...oneClick} onClick={() => void actions.stopHelpers()}>Stop all</Button>}
      </div>
      <Blocks plan={steps} over label={words} />
    </div>
  );
}

function HelperRow({ helper: h, open, now, sessionId, onSelect }: { helper: Helper; open: boolean; now: number; sessionId: string | null; onSelect: (id: string | null) => void }) {
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => onSelect(open ? null : h.id)} className="row min-h-14 gap-3 px-2.5 py-2">
        <RankAvatar name={h.name} role={h.role} working={h.state === "working"} />
        <span className="min-w-0 flex-1">
          {/* One line, whatever the names are. Where the side is narrow the name has it alone: the rest is one click away. */}
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium">{crewName(h.name)}</span>
            <span className="shrink-0 text-xs text-ink-3 @max-[26rem]:hidden">{RANK_META[inferRank(h.name, h.role)].label}</span>
            {h.ran && <Badge tone="quiet" className="block h-4.5 min-w-0 shrink-[3] truncate px-1.5 leading-4.5 @max-[26rem]:hidden">{h.ran}</Badge>}
          </span>
          <span className={(open ? "block truncate" : lineCut(h)) + " text-meta text-ink-2"}>{open ? helperStands(h) : helperLine(h)}</span>
        </span>
        <HelperEnd helper={h} now={now} />
      </button>
      <Fold open={open && Boolean(sessionId)}>{() => <HelperDetail sessionId={sessionId!} helper={h} />}</Fold>
    </div>
  );
}

export function CrewCard({ run, sessionId, selected, onSelect }: { run: RunState; sessionId: string | null; selected: string | null; onSelect: (id: string | null) => void }) {
  const going = workingHelpers(run).length > 0;
  const now = useNow(run.running || going);
  const helpers = crewOrder(run, selected);
  const stands = standsNow(run, now);
  const step = liveLine(run) ?? (going ? WAITING : "");
  const { find } = useUi();
  const line = (
    <>
      <RankAvatar name="coordinator" role="coordinator" working={run.running && stands.how === "works"} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex items-baseline gap-3">
          <span className={cn("min-w-0 flex-1 truncate font-medium", TONES[stands.how])}>{stands.title}</span>
          {stands.aside && <span className={cn("shrink-0 text-ink-3", run.running ? "nums" : "text-meta tabular-nums")}>{stands.aside}</span>}
        </span>
        {stands.said && <span className="line-clamp-4 break-words text-ink-2">{stands.said}</span>}
        {step && <span className="block truncate text-meta text-ink-3">{step}</span>}
      </span>
    </>
  );
  return (
    <section aria-label="Crew">
      <div className="card p-1.5">
        {/* A click brings up what it said last. Before it has said anything there is nothing to press. */}
        {stands.id && stands.said
          ? <button type="button" onClick={() => find({ id: stands.id! })} className="row items-start gap-3 px-2.5 py-2">{line}</button>
          : <div className="flex gap-3 px-2.5 py-2">{line}</div>}
        {helpers.length > 0 && (
          <div className="mt-1 border-t border-hairline pt-1">
            {helpers.length > 1 && <HelperCount helpers={helpers} />}
            {helpers.map((h) => <HelperRow key={h.id} helper={h} open={selected === h.id} now={now} sessionId={sessionId} onSelect={onSelect} />)}
          </div>
        )}
      </div>
    </section>
  );
}