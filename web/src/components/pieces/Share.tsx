// "donut": one level bar cut into shares, with the parts listed under it.
import { valueText } from "@/lib/chart-scale";
import type { ChartPiece } from "@/lib/pieces";
import { cn } from "@/lib/utils";
import { FILL } from "./chart-parts.tsx";

export function parts(chart: ChartPiece): { name: string; value: number; share: number }[] {
  let list = chart.labels.map((name, i) => ({ name, value: Math.max(0, chart.series[0].values[i] ?? 0) }));
  if (list.length > 6) {
    const big = [...list].sort((a, b) => b.value - a.value).slice(0, 5);
    const rest = list.filter((p) => !big.includes(p)).reduce((sum, p) => sum + p.value, 0);
    list = [...list.filter((p) => big.includes(p)), { name: "Other", value: rest }];
  }
  const total = list.reduce((sum, p) => sum + p.value, 0);
  return list.map((p) => ({ ...p, share: total ? (p.value / total) * 100 : 0 }));
}

const percent = (n: number) => (n > 0 && n < 1 ? "<1%" : Math.round(n) + "%");

export function Share({ chart, grow }: { chart: ChartPiece; grow: boolean }) {
  const list = parts(chart);
  return (
    <div>
      <div className="h-3 overflow-hidden rounded-[4px] bg-track" aria-hidden="true">
        <div className={cn("flex h-full gap-0.5", grow && "grow-right")}>
          {list.map((p, i) => p.share > 0 && <div key={i} title={p.name + " " + percent(p.share)} className={cn("min-w-0.5 basis-0 bg-clip-padding", FILL[i])} style={{ flexGrow: p.share }} />)}
        </div>
      </div>
      <ul className="mt-3 divide-y divide-hairline">
        {list.map((p, i) => (
          <li key={i} className="flex items-center gap-3 py-2">
            <span className={cn("size-2 shrink-0 rounded-[2px]", FILL[i])} />
            <span className={cn("min-w-0 flex-1 truncate", chart.focus === p.name && "font-medium")}>{p.name}</span>
            <span className="nums shrink-0 text-ink-3">{valueText(p.value, chart.unit)}</span>
            <span className="nums w-10 shrink-0 text-right">{percent(p.share)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
