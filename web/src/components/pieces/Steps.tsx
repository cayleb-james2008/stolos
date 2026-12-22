import { Check } from "lucide-react";
import type { Step } from "@/lib/pieces";
import { cn } from "@/lib/utils";
import { Figure } from "./Figure.tsx";

const SAID = { done: "Done: ", now: "Now: ", later: "Later: " };

export function Steps({ title, items }: { title?: string; items: Step[] }) {
  return (
    <Figure title={title} label={title ?? "Steps"}>
      <ol className="list-none">
        {items.map((s, i) => (
          <li key={i} className="relative flex gap-3 pb-4 last:pb-0" aria-current={s.state === "now" ? "step" : undefined}>
            {i < items.length - 1 && <span className="absolute top-5 bottom-0 left-[7.5px] w-px bg-hairline-strong" aria-hidden="true" />}
            <span className="grid h-5 w-4 shrink-0 place-items-center" aria-hidden="true">
              {s.state === "done" ? (
                <Check className="size-4 text-good [stroke-width:2]" />
              ) : (
                <span className={cn("size-2.5 rounded-[2px]", s.state === "now" ? "bg-accent ring-4 ring-accent-soft" : "border border-icon bg-surface")} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn(s.state === "now" && "font-medium", s.state === "later" && "text-ink-2")}>
                <span className="sr-only">{SAID[s.state]}</span>
                {s.title}
              </p>
              {s.text && <p className="text-meta text-ink-2">{s.text}</p>}
            </div>
          </li>
        ))}
      </ol>
    </Figure>
  );
}
