// Level bars with the value at the end: for a few values, or many long names.
import { valueText } from "@/lib/chart-scale";
import type { ChartPiece } from "@/lib/pieces";
import { cn } from "@/lib/utils";
import { colorOf, faded, FILL, Tooltip } from "./chart-parts.tsx";
import { useMarks } from "./hooks.ts";

export function Bars({ chart, grow }: { chart: ChartPiece; grow: boolean }) {
  const { labels, series, unit } = chart;
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const lo = Math.min(0, ...all);
  const hi = Math.max(0, ...all);
  const range = hi - lo || 1;
  // Room for the written value on each side that has bars.
  const room = Math.max(...all.map((v) => valueText(v, unit).length), 1) + 1 + "ch";
  const left = lo < 0 ? room : "0px";
  const right = hi > 0 || lo === 0 ? room : "0px";
  const inner = "(100% - " + left + " - " + right + ")";
  const x = (v: number) => "calc(" + left + " + " + inner + " * " + (v - lo) / range + ")";
  const { active, mark } = useMarks(labels.length * series.length);

  return (
    <div className="grid grid-cols-[fit-content(38%)_minmax(0,1fr)] gap-x-3 gap-y-2" data-marks>
      {labels.map((label, li) => (
        <div key={li} className="contents">
          <span title={label} className={cn("min-w-0 self-center truncate text-meta", chart.focus === label ? "font-medium text-ink" : "text-ink-2")} aria-hidden="true">{label}</span>
          <div className="relative flex min-w-0 flex-col gap-0.5">
            {series.map((one, si) => {
              const v = one.values[li] ?? null;
              const i = li * series.length + si;
              const n = v ?? 0;
              return (
                <button key={si} {...mark(i)} aria-label={label + ", " + one.name + ": " + valueText(v, unit)} title={series.length > 1 ? one.name : undefined} className={cn("nums relative block w-full cursor-default rounded-[4px]", series.length > 1 ? "h-4" : "h-6")}>
                  {lo < 0 && <span className="absolute -inset-y-1 border-l border-hairline-strong" style={{ left: x(0) }} />}
                  {n !== 0 && (
                    <span
                      className={cn("absolute inset-y-0.5 min-w-px transition-opacity", n > 0 ? "rounded-r-[4px]" : "rounded-l-[4px]", grow && (n > 0 ? "grow-right" : "grow-left"), FILL[colorOf(chart, si, li)], faded(chart, si) && "opacity-35", active !== null && active !== i && "opacity-55")}
                      style={{ left: x(Math.min(n, 0)), width: "calc(" + inner + " * " + Math.abs(n) / range + ")" }}
                    />
                  )}
                  <span
                    className={cn("absolute inset-y-0 flex items-center whitespace-nowrap", (chart.focus === label && series.length === 1) || active === i ? "text-ink" : "text-ink-2")}
                    style={n < 0 ? { right: "calc(100% - " + x(n) + " + 8px)" } : { left: "calc(" + x(n) + " + 8px)" }}
                  >
                    {v === null ? "–" : valueText(v, unit)}
                  </span>
                </button>
              );
            })}
            {active !== null && Math.floor(active / series.length) === li && (() => {
              const si = active % series.length;
              const v = series[si].values[li] ?? null;
              return <Tooltip tip={{ x: (((v ?? 0) / 2 - lo) / range) * 100, y: si * 18, label, rows: [{ name: series[si].name, value: valueText(v, unit), color: colorOf(chart, si, li) }] }} />;
            })()}
          </div>
        </div>
      ))}
    </div>
  );
}
