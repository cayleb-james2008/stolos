// What waits for him, how far the plan is, the crew roster with model/worktree chips, and live swarm board posts.
import { Check, GitBranch } from "lucide-react";
import { AskCard } from "@/components/chat/AskCard";
import { HelperEnd, helperLine } from "@/components/chat/FleetCard";
import { inferRank, RANK_META, RankAvatar, type AgentRank } from "@/components/avatar/RankAvatar";
import { Badge } from "@/components/ui/Badge";
import { Fold } from "@/components/ui/Fold";
import { Blocks, Chase } from "@/components/ui/Mark";
import { timeAgo } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { crewName } from "@/lib/people";
import { goal, helperList, liveLine, pendingAsks, planDone } from "@/lib/run-view";
import { ticking } from "@/lib/tool-text";
import type { RunState } from "@/lib/run-state";
import type { SwarmPost } from "@/lib/types";
import { cn } from "@/lib/utils";
import { HelperDetail } from "./HelperDetail.tsx";

function PlanCard({ run }: { run: RunState }) {
  const { plan } = run;
  const over = !run.running;
  return (
    <section aria-label="Plan" className="card space-y-3 p-4">
      <div className="flex items-baseline gap-3">
        <h3 className="line-clamp-2 min-w-0 flex-1 font-medium break-words">{goal(run) || "Plan"}</h3>
        <span className="nums shrink-0 text-ink-3">{planDone(plan)}/{plan.length}</span>
      </div>
      <Blocks plan={plan} over={over} />
      <ol className="space-y-2">
        {plan.map((step, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <span className="grid h-5 w-4 shrink-0 place-items-center">
              {step.state === "done" ? <Check className="size-4 text-good" role="img" aria-label="Done" />
                : step.state === "doing" && !over ? <Chase label="Doing" />
                : <span role="img" aria-label="To do" className="size-2 rounded-[2px] border border-icon" />}
            </span>
            <span className={cn("min-w-0 break-words", step.state === "done" ? "text-ink-2" : step.state === "todo" && "text-ink-3")}>{step.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Member({ name, role, model, branch, line, end, working, expanded, onClick }: {
  name: string;
  role?: string;
  model?: string;
  branch?: string;
  line: string;
  end: React.ReactNode;
  working: boolean;
  expanded?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <RankAvatar name={name} role={role} working={working} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="truncate font-medium">{crewName(name)}</span>
          {role !== "coordinator" && <span className="shrink-0 text-xs text-ink-3">{RANK_META[inferRank(name, role)].label}</span>}
          {model && <Badge tone="quiet" className="h-4.5 px-1.5">{model}</Badge>}
        </span>
        <span className="block truncate text-meta text-ink-2">{line}</span>
        {branch && (
          <span className="mt-0.5 inline-flex max-w-full items-center gap-1 font-mono text-xs text-ink-3">
            <GitBranch className="size-3 shrink-0 text-icon" aria-hidden="true" />
            <span className="truncate">{branch}</span>
          </span>
        )}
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

export function FleetTab({ run, sessionId, selected, onSelect }: { run: RunState; sessionId: string | null; selected: string | null; onSelect: (id: string | null) => void }) {
  const asks = pendingAsks(run);
  const now = useNow(run.running);
  const helpers = helperList(run).sort((a, b) => Number(b.state === "working") - Number(a.state === "working"));
  if (!run.running && !run.items.length && !run.swarmPosts.length) return <Nobody />;
  return (
    <div className="space-y-3">
      {asks.map((a) => <AskCard key={a.id} ask={a} compact />)}
      {run.plan.length > 0 && <PlanCard run={run} />}
      <section aria-label="Crew" className="card p-1.5">
        <Member
          name="coordinator"
          role="coordinator"
          branch={run.worktree?.branch}
          working={run.running && !asks.length}
          line={liveLine(run) ?? "Standing by"}
          end={run.running ? <span className="nums shrink-0 text-ink-3">{ticking(now - run.turnStartedAt)}</span> : null}
        />
        {helpers.map((h) => (
          <div key={h.id}>
            <Member
              name={h.name}
              role={h.role}
              model={h.model}
              branch={h.worktreeBranch}
              working={h.state === "working"}
              line={helperLine(h)}
              end={<HelperEnd helper={h} now={now} />}
              expanded={selected === h.id}
              onClick={() => onSelect(selected === h.id ? null : h.id)}
            />
            <Fold open={selected === h.id && Boolean(sessionId)}>{() => <HelperDetail sessionId={sessionId!} helper={h} />}</Fold>
          </div>
        ))}
      </section>
      {run.swarmPosts.length > 0 && <SwarmBoardCard posts={run.swarmPosts} />}
      {!run.running && !helpers.length && !run.swarmPosts.length && (
        <p className="px-2 text-meta text-ink-3">One agent was enough for this. A bigger job gets a crew.</p>
      )}
    </div>
  );
}
