// How full his plans are, the fullest first, so a limit never comes as a surprise.
import { LOW, moment, OUT } from "../../../../opencode/gui/side.ts";
import { usePlans } from "@/app/usePlans";
import { cn } from "@/lib/utils";

export function PlansCard() {
  const plans = usePlans();
  if (!plans.length) return null;
  const now = Date.now();
  return (
    <section aria-label="Your plans" className="card space-y-3.5 p-4">
      <h3 className="font-medium">Your plans</h3>
      {plans.map((p) => {
        const out = p.percent >= OUT, low = p.percent >= LOW;
        return (
          <div key={p.name} className="space-y-1.5">
            <p className="flex items-baseline gap-3">
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className={cn("shrink-0 text-meta tabular-nums", out ? "text-bad" : low ? "text-warn" : "text-ink-3")}>{p.percent}% used</span>
            </p>
            <div role="img" aria-label={p.percent + " percent used"} className="h-1.5 overflow-hidden rounded-[2px] bg-track">
              <div className={cn("h-full transition-[width] duration-(--reveal)", out ? "bg-dot-red" : low ? "bg-dot-amber" : "bg-icon")} style={{ width: p.percent + "%" }} />
            </div>
            <p className="truncate text-xs text-ink-3">{[p.window, p.resets > now ? "starts over " + moment(p.resets, now) : ""].filter(Boolean).join(" · ")}</p>
          </div>
        );
      })}
    </section>
  );
}