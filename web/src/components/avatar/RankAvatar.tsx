// One soldier per helper, standing free. Drawn on a grid of 14, so only sizes that are a multiple of 14 come out sharp.
import { cn } from "@/lib/utils";
import { inferRank, paletteOf, type AgentRank } from "../../../../opencode/gui/soldiers.ts";
import { SPRITE_ROWS } from "../../../../opencode/gui/sprites.ts";

export { inferRank, type AgentRank };

export const RANK_META: Record<AgentRank, { label: string }> = {
  commander: { label: "Commander" },
  sentinel: { label: "Sentinel" },
  knight: { label: "Knight" },
  scout: { label: "Scout" },
  tactician: { label: "Tactician" },
};

export function RankAvatar({ name, role, rank: explicitRank, size = 28, working, className }: {
  name: string;
  role?: string;
  rank?: AgentRank;
  size?: number;
  working?: boolean;
  className?: string;
}) {
  const rank = explicitRank || inferRank(name, role);
  const palette = paletteOf(name, rank);
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" shapeRendering="crispEdges" role="img" aria-label={`${name || "unit"} (${RANK_META[rank].label})`} data-rank-avatar={rank} className={cn("shrink-0", working && "at-work", className)}>
      {SPRITE_ROWS[rank].flatMap((row, y) => [...row].map((cell, x) => (cell === "." ? null : <rect key={`${x}:${y}`} x={x} y={y} width="1" height="1" fill={palette[cell]} />)))}
    </svg>
  );
}