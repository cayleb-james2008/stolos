// One soldier per helper, standing free. The rank comes from its role, the cloak colour from its name.
// Drawn on a grid of 14, so only sizes that are a multiple of 14 come out sharp.
import { cn } from "@/lib/utils";
import { SPRITE_ROWS } from "./sprites.ts";

export type AgentRank = "commander" | "knight" | "sentinel" | "scout" | "tactician";

export const RANK_META: Record<AgentRank, { label: string }> = {
  commander: { label: "Commander" },
  sentinel: { label: "Sentinel" },
  knight: { label: "Knight" },
  scout: { label: "Scout" },
  tactician: { label: "Tactician" },
};

export function inferRank(name: string, role?: string): AgentRank {
  const combined = `${role || ""} ${name || ""}`.toLowerCase();
  if (/(?:commander|coordinator|coord|director|lead|architect|captain|chief)/.test(combined)) return "commander";
  if (/(?:sentinel|verif|audit|security|guard|grader|reviewer|tester)/.test(combined)) return "sentinel";
  if (/(?:tactician|harness|radar|rsi|planner|strateg|scholar|analyst)/.test(combined)) return "tactician";
  if (/(?:scout|monitor|narrator|research|explor|watch|recon)/.test(combined)) return "scout";
  return "knight";
}

const CLOAKS = ["#4f46e5", "#0284c7", "#0d9488", "#16a34a", "#d97706", "#dc2626", "#7c3aed", "#db2777", "#2563eb", "#65a30d"];

function cloakOf(name: string): string {
  let hash = 0;
  for (const c of name || "unit") hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return CLOAKS[hash % CLOAKS.length]!;
}

function shade(hex: string, factor: number): string {
  const v = parseInt(hex.slice(1), 16);
  const part = (shift: number) => Math.min(255, Math.max(0, Math.round(((v >> shift) & 255) * factor))).toString(16).padStart(2, "0");
  return `#${part(16)}${part(8)}${part(0)}`;
}

export function RankAvatar({ name, role, rank: explicitRank, size = 28, working, className }: {
  name: string;
  role?: string;
  rank?: AgentRank;
  size?: number;
  working?: boolean;
  className?: string;
}) {
  const rank = explicitRank || inferRank(name, role);
  const cloak = cloakOf(name);
  const palette: Record<string, string> = {
    c: cloak, d: shade(cloak, 0.52), a: rank === "commander" ? "#fbbf24" : shade(cloak, 1.35),
    g: "#fbbf24", G: "#b45309", s: "#b9c2d0", m: "#64748b", f: "#f6d7bd", e: "#16131c",
    r: "#fef3c7", w: "#d97706", p: "#34d399", h: "#94a3b8", k: "#475569",
  };
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" shapeRendering="crispEdges" role="img" aria-label={`${name || "unit"} (${RANK_META[rank].label})`} data-rank-avatar={rank} className={cn("shrink-0", working && "at-work", className)}>
      {SPRITE_ROWS[rank].flatMap((row, y) => [...row].map((cell, x) => (cell === "." ? null : <rect key={`${x}:${y}`} x={x} y={y} width="1" height="1" fill={palette[cell]} />)))}
    </svg>
  );
}