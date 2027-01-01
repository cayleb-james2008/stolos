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

/** A plan as a row of blocks, one per step. */
export function Blocks({ plan, over, label }: { plan: PlanStep[]; over: boolean; label?: string }) {
  const done = planDone(plan);
  const all = done === plan.length;
  return (
    <div role="img" aria-label={label ?? done + " of " + plan.length + " steps done"} className="flex gap-0.5">
      {plan.map((step, i) => (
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