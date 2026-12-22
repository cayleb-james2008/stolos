import { cn } from "@/lib/utils";
import type { Stat } from "@/lib/pieces";
import { Figure } from "./Figure.tsx";

const COLUMNS = ["", "grid-cols-1", "grid-cols-2", "grid-cols-2 @md:grid-cols-3", "grid-cols-2 @lg:grid-cols-4", "grid-cols-2 @md:grid-cols-3 @2xl:grid-cols-5", "grid-cols-2 @md:grid-cols-3"];

export function Stats({ items, title }: { items: Stat[]; title?: string }) {
  return (
    <Figure title={title} label={title ?? "Figures"}>
      {/* Each column draws its own left line; the first one of every row is clipped away. */}
      <div className="overflow-hidden">
        <dl className={cn("-ml-[17px] grid gap-y-4", COLUMNS[items.length])}>
          {items.map((s, i) => (
            <div key={i} className="min-w-0 border-l border-hairline px-4">
              <dt className="text-meta text-ink-2">{s.label}</dt>
              <dd className="mt-1 text-title font-medium break-words tabular-nums">{s.value}</dd>
              {s.was && <dd className="text-meta text-ink-3 tabular-nums">was {s.was}</dd>}
            </div>
          ))}
        </dl>
      </div>
    </Figure>
  );
}
