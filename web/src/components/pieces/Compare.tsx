import { Minus, Plus } from "lucide-react";
import type { Column } from "@/lib/pieces";
import { cn } from "@/lib/utils";
import { Figure } from "./Figure.tsx";

export function Compare({ title, columns }: { title?: string; columns: Column[] }) {
  const three = columns.length === 3;
  return (
    <Figure title={title} label={title ?? "Comparison"}>
      <div className={cn("grid divide-y divide-hairline", columns.length > 1 && (three ? "@xl:grid-cols-3 @xl:divide-x @xl:divide-y-0" : "@md:grid-cols-2 @md:divide-x @md:divide-y-0"))}>
        {columns.map((c, i) => (
          <section key={i} className={cn("min-w-0 py-4 first:pt-0 last:pb-0", three ? "@xl:px-4 @xl:py-0 @xl:first:pl-0 @xl:last:pr-0" : "@md:px-4 @md:py-0 @md:first:pl-0 @md:last:pr-0")}>
            <p className="font-medium text-balance">{c.title}</p>
            {/* The line is kept when nothing is recommended beside it, so the lists start level. */}
            {columns.some((x) => x.pick) && <p className={cn("text-meta text-ink-3", !c.pick && "invisible hidden", !c.pick && (three ? "@xl:block" : "@md:block"))}>Recommended</p>}
            <ul className="mt-3 list-none space-y-2 text-meta">
              {c.good.map((t, x) => (
                <li key={"g" + x} className="flex gap-2">
                  <Plus className="mt-0.5 size-4 shrink-0 text-good" aria-label="For:" />
                  <span className="min-w-0 break-words">{t}</span>
                </li>
              ))}
              {c.bad.map((t, x) => (
                <li key={"b" + x} className="flex gap-2 text-ink-2">
                  <Minus className="mt-0.5 size-4 shrink-0 text-icon" aria-label="Against:" />
                  <span className="min-w-0 break-words">{t}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Figure>
  );
}
