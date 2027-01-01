// What waits for him, how far the plan is, the crew roster with model chips, the last check, and live swarm board posts.
import { useState } from "react";
import { Check } from "lucide-react";
import { AskCard } from "@/components/chat/AskCard";
import { HelperEnd, helperLine, helperStands, lineCut } from "@/components/chat/FleetCard";
import { inferRank, RANK_META, RankAvatar, type AgentRank } from "@/components/avatar/RankAvatar";
import { Badge } from "@/components/ui/Badge";
import { Fold } from "@/components/ui/Fold";
import { Button, oneClick } from "@/components/ui/Button";
import { useUi } from "@/app/ui";
import { Blocks, Chase } from "@/components/ui/Mark";
import { timeAgo } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { crewName } from "@/lib/people";
import { crewOrder, failsStill, liveLine, pendingAsks, planDone, WAITING, workedFor, workingHelpers } from "@/lib/run-view";
import { ticking } from "@/lib/tool-text";
import type { RunState } from "@/lib/run-state";
import type { Helper, LastCheck, PlanStep, SwarmPost } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AskedCard } from "./AskedCard.tsx";
import { HelperDetail } from "./HelperDetail.tsx";

/** A longer one shows what is still to do first, and only so much of it. */
const LONG_PLAN = 10;
const AT_FIRST = 6;

function PlanCard({ run }: { run: RunState }) {
  const { plan } = run;
  const [all, setAll] = useState(false);
  const long = plan.length > LONG_PLAN;
  const steps = long ? [...plan.filter((p) => p.state !== "done"), ...plan.filter((p) => p.state === "done")].slice(0, all ? undefined : AT_FIRST) : plan;
  const over = !run.running && !workingHelpers(run).length;
  return (
    <section aria-label="Plan" className="card space-y-3 p-4">
      <div className="flex items-baseline gap-3">
        <h3 className="line-clamp-2 min-w-0 flex-1 font-medium break-words">{run.asked ? "What you asked for" : "Steps"}</h3>
        <span className="nums shrink-0 text-ink-3">{planDone(plan)}/{plan.length}</span>
      </div>
      <Blocks plan={plan} over={over} />
      <ol className="space-y-2">
        {steps.map((step, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <span className="grid h-5 w-4 shrink-0 place-items-center">
              {step.state === "done" ? <Check className="size-4 text-good" role="img" aria-label="Done" />
                : step.state === "doing" && !over ? <Chase label="Doing" />
                : <span role="img" aria-label="To do" className="size-2 rounded-[2px] border border-icon" />}
            </span>
            <span className={cn("min-w-0 break-words", long && (all ? "line-clamp-6" : "line-clamp-2"), step.state === "done" ? "text-ink-2" : step.state === "todo" && "text-ink-3")}>{step.text}</span>
          </li>
        ))}
      </ol>
      {long && <Button variant="ghost" size="sm" onClick={() => setAll(!all)} className="-ml-2">{all ? "Show fewer" : "Show all " + plan.length}</Button>}
    </section>
  );
}

const WENT = { passed: ["Passed", "text-good"], failed: ["Failed", "text-bad"], ran: ["Ran", "text-ink-2"] } as const;

/** A check of a chat in OpenCode, as the panel there shows it: the last one, and one that failed before and was not run again. */
function CheckCard({ check, title = "Last check" }: { check: LastCheck; title?: string }) {
  const [went, color] = WENT[check.verdict] ?? WENT.ran, word = title === "Last check" ? went : "";
  return (
    <section aria-label={title} className="card space-y-1 p-4">
      <div className="flex items-baseline gap-3">
        <h3 className="min-w-0 flex-1 font-medium">{title}</h3>
        {word && <span className={"shrink-0 font-medium " + color}>{word}</span>}
      </div>
      {check.detail && <p className={cn("line-clamp-2 text-meta break-words", word ? "text-ink-2" : color)}>{check.detail}</p>}
      <p className="truncate font-mono text-xs text-ink-3" title={check.command}>{check.command}</p>
    </section>
  );
}

/** How far the helpers are, at a glance: a block is filled once its helper is done. */
function HelperCount({ helpers }: { helpers: Helper[] }) {
  const { actions } = useUi();
  const steps: PlanStep[] = helpers.map((h) => ({ text: h.name, state: h.state === "done" ? "done" : "todo" }));
  const words = planDone(steps) + " of " + helpers.length + " helpers done";
  return (
    <div className="space-y-1.5 px-2.5 pt-1 pb-1.5">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <p className="text-meta text-ink-2">{words}</p>
        {helpers.some((h) => h.stops && h.state === "working") && <Button variant="ghost" size="sm" {...oneClick} onClick={() => void actions.stopHelpers()}>Stop all</Button>}
      </div>
      <Blocks plan={steps} over label={words} />
    </div>
  );
}

function Member({ name, role, model, branch, line, cut = "block truncate", end, working, expanded, onClick }: {
  name: string;
  role?: string;
  model?: string;
  branch?: string;
  line: string;
  cut?: string;
  end: React.ReactNode;
  working: boolean;
  expanded?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <RankAvatar name={name} role={role} working={working} />
      <span className="min-w-0 flex-1">
        {/* One line, whatever the names are. Where the side is narrow the name has it alone: the rest is one click away. */}
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-medium">{crewName(name)}</span>
          {role !== "coordinator" && <span className="shrink-0 text-xs text-ink-3 @max-[26rem]:hidden">{RANK_META[inferRank(name, role)].label}</span>}
          {model && <Badge tone="quiet" className="block h-4.5 min-w-0 shrink-[3] truncate px-1.5 leading-4.5 @max-[26rem]:hidden">{model}</Badge>}
        </span>
        <span className={cut + " text-meta text-ink-2"}>{line}</span>
      </span>
      {end}
    </>
  );
  return onClick
    ? <button type="button" aria-expanded={expanded} onClick={onClick} className="row min-h-14 gap-3 px-2.5 py-2">{body}</button>
    : <div className="flex min-h-14 items-center gap-3 px-2.5 py-2">{body}</div>;
}

function SwarmBoardCard({ posts }: { posts: SwarmPost[] }) {
  const recent = posts.slice(-12);
  return (
    <section aria-label="Swarm board" className="card space-y-2.5 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-medium">Swarm board</h3>
        <span className="nums text-ink-3">{posts.length}</span>
      </div>
      <ul className="space-y-2.5">
        {recent.map((post) => (
          <li key={post.seq + "-" + post.agent} className="space-y-1 border-t border-hairline pt-2.5 first:border-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-ink">{crewName(post.agent)}</span>
              {post.model && <Badge tone="quiet" className="h-4.5 px-1.5">{post.model}</Badge>}
              <span className="ml-auto text-xs text-ink-3 tabular-nums">{timeAgo(post.at)}</span>
            </div>
            <p className="text-meta break-words text-ink-2">{post.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const RANKS: AgentRank[] = ["scout", "knight", "commander", "sentinel", "tactician"];

function Nobody() {
  return (
    <div className="flex flex-col items-center gap-4 px-6 pt-10 text-center">
      <div aria-hidden="true" className="flex items-end gap-2 border-b border-hairline-strong px-4">
        {RANKS.map((r) => <RankAvatar key={r} name={r} rank={r} size={42} />)}
      </div>
      <p className="text-ink-2">A small job takes one agent. A big one gets a crew, and each helper shows here with its part.</p>
    </div>
  );
}

export function FleetTab({ run, more, sessionId, selected, onSelect }: { run: RunState; more: boolean; sessionId: string | null; selected: string | null; onSelect: (id: string | null) => void }) {
  const asks = pendingAsks(run);
  const going = workingHelpers(run).length > 0;
  const now = useNow(run.running || going);
  const helpers = crewOrder(run);
  if (!run.running && !run.items.length && !run.swarmPosts.length) return <Nobody />;
  return (
    <div className="@container space-y-3">
      {asks.map((a) => <AskCard key={a.id} ask={a} compact />)}
      {!run.asked && <AskedCard run={run} more={more} />}
      {run.plan.length > 0 && <PlanCard run={run} />}
      <section aria-label="Crew" className="space-y-1">
        {/* Where things stand, not something to click: only a helper opens, so only helpers stand on a card. */}
        <div className="px-1.5"><Member
          name="coordinator"
          role="coordinator"
          working={run.running && !asks.length}
          line={liveLine(run) ?? (going ? WAITING : "Standing by")}
          end={run.running ? <span className="nums shrink-0 text-ink-3">{ticking(workedFor(run, now))}</span> : null}
        /></div>
        {helpers.length > 1 && <HelperCount helpers={helpers} />}
        {helpers.length > 0 && <div className="card p-1.5">{helpers.map((h) => (
          <div key={h.id}>
            <Member
              name={h.name}
              role={h.role}
              model={h.ran}
              working={h.state === "working"}
              line={selected === h.id ? helperStands(h) : helperLine(h)}
              cut={selected === h.id ? undefined : lineCut(h)}
              end={<HelperEnd helper={h} now={now} />}
              expanded={selected === h.id}
              onClick={() => onSelect(selected === h.id ? null : h.id)}
            />
            <Fold open={selected === h.id && Boolean(sessionId)}>{() => <HelperDetail sessionId={sessionId!} helper={h} />}</Fold>
          </div>
        ))}</div>}
      </section>
      {failsStill(run).map((check) => <CheckCard key={check.command} check={check} title="A check still fails" />)}
      {run.lastCheck && <CheckCard check={run.lastCheck} />}
      {run.swarmPosts.length > 0 && <SwarmBoardCard posts={run.swarmPosts} />}
      {!run.running && !helpers.length && !run.swarmPosts.length && (
        <p className="px-2 text-meta text-ink-3">One agent was enough for this. A bigger job gets a crew.</p>
      )}
    </div>
  );
}
