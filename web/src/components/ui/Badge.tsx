// One small label or count, five tones.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  quiet: "bg-track text-ink-2",
  info: "bg-accent-soft text-accent",
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
};
export type BadgeTone = keyof typeof TONES;

export function Badge({ tone = "quiet", className, children }: { tone?: BadgeTone; className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-chip px-1.5 text-xs font-medium whitespace-nowrap tabular-nums", TONES[tone], className)}>{children}</span>;
}