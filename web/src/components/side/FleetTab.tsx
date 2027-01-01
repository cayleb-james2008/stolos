// What waits for him, how the run stands and who works on it, what it looks like now, how far it is, and how full his plans
// are. Most wanted first.
import { AskCard } from "@/components/chat/AskCard";
import { RankAvatar, type AgentRank } from "@/components/avatar/RankAvatar";
import { Badge } from "@/components/ui/Badge";
import { timeAgo } from "@/lib/format";
import { crewName } from "@/lib/people";
import { pendingAsks } from "@/lib/run-view";
import type { RunState } from "@/lib/run-state";
import type { SwarmPost } from "@/lib/types";
import { CrewCard } from "./CrewCard.tsx";
import { LatestPictures } from "./LatestPictures.tsx";
import { PlansCard } from "./PlansCard.tsx";
import { CheckLines, ProgressCard } from "./ProgressCard.tsx";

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
    <div className="flex flex-col items-center gap-4 px-6 pt-10 pb-6 text-center">
      <div aria-hidden="true" className="flex items-end gap-2 border-b border-hairline-strong px-4">
        {RANKS.map((r) => <RankAvatar key={r} name={r} rank={r} size={42} />)}
      </div>
      <p className="text-ink-2">A small job takes one agent. A big one gets a crew, and each helper shows here with its part.</p>
    </div>
  );
}

export function FleetTab({ run, sessionId, selected, onSelect }: { run: RunState; sessionId: string | null; selected: string | null; onSelect: (id: string | null) => void }) {
  const empty = !run.running && !run.items.length && !run.swarmPosts.length;
  return (
    <div className="@container space-y-3">
      {empty ? <Nobody /> : (
        <>
          {pendingAsks(run).map((a) => <AskCard key={a.id} ask={a} compact />)}
          <CrewCard run={run} sessionId={sessionId} selected={selected} onSelect={onSelect} />
          {sessionId && <LatestPictures run={run} sessionId={sessionId} />}
          <ProgressCard run={run} />
          <CheckLines run={run} />
          {run.swarmPosts.length > 0 && <SwarmBoardCard posts={run.swarmPosts} />}
        </>
      )}
      <PlansCard />
    </div>
  );
}