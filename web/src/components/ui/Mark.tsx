// The small marks that say how something stands. Square, like every pixel of the crown and the crew.
import type { PlanStep } from "@/lib/types";
import { planDone } from "@/lib/run-view";
import { cn } from "@/lib/utils";

/** Four pixels taking turns: something is under way. */
export function Chase({ label, className }: { label?: string; className?: string }) {
  return (
    <span role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={cn("chase text-accent", className)}>
      <i /><i /><i /><i />
    </span>
  );
}

const COLORS = { good: "bg-dot-green", warn: "bg-dot-amber", bad: "bg-dot-red", quiet: "bg-icon" };

export function Dot({ tone, label, className }: { tone: keyof typeof COLORS; label: string; className?: string }) {
  return <span role="img" aria-label={label} title={label} className={cn("size-2 shrink-0 rounded-[2px]", COLORS[tone], className)} />;
}

/** So many blocks stand side by side in the narrowest side. */
const FIT = 50;

const FIRST = { done: 0, doing: 1, todo: 2 };

/** How far a plan is as a row of blocks, one per step, the done ones first; a longer one is a single bar. */
export function Blocks({ plan, over, label }: { plan: PlanStep[]; over: boolean; label?: string }) {
  const done = planDone(plan);
  const all = done === plan.length;
  const words = label ?? done + " of " + plan.length + " steps done";
  if (plan.length > FIT) return (
    <div role="img" aria-label={words} className="h-1.5 overflow-hidden rounded-[2px] bg-track">
      <div className={cn("h-full transition-[width] duration-(--reveal)", all ? "bg-dot-green" : "bg-accent")} style={{ width: (100 * done) / plan.length + "%" }} />
    </div>
  );
  return (
    <div role="img" aria-label={words} className="flex gap-0.5">
      {[...plan].sort((a, b) => FIRST[a.state] - FIRST[b.state]).map((step, i) => (
        <span
          key={i}
          className={cn(
            "h-1.5 min-w-1 flex-1 rounded-[2px] transition-colors duration-(--reveal)",
            step.state === "done" ? (all ? "bg-dot-green" : "bg-accent") : step.state === "doing" && !over ? "at-turn bg-accent" : "bg-track",
          )}
        />
      ))}
    </div>
  );
}