// Upright bars.
import { niceScale, place, tickText, valueText } from "@/lib/chart-scale";
import type { ChartPiece } from "@/lib/pieces";
import { cn } from "@/lib/utils";
import { colorOf, faded, FILL, Tooltip } from "./chart-parts.tsx";
import { useMarks, useWidth } from "./hooks.ts";

export const PLOT = 176;

export function YAxis({ ticks, at }: { ticks: number[]; at: (v: number) => number }) {
  return (
    <div className="nums relative shrink-0 text-ink-3" style={{ height: PLOT, width: Math.max(...ticks.map((t) => tickText(t).length)) + "ch" }} aria-hidden="true">
      {ticks.map((t) => <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: at(t) + "%" }}>{tickText(t)}</span>)}
    </div>
  );
}

export function Columns({ chart, grow }: { chart: ChartPiece; grow: boolean }) {
  const { labels, series, unit } = chart;
  const scale = niceScale(series.flatMap((s) => s.values));
  const at = (v: number) => place(v, scale) * 100;
  const { active, mark } = useMarks(labels.length * series.length);
  const [ref, width] = useWidth<HTMLDivElement>();
  // Every label when there is room for some of it, else every second, third and so on.
  const stride = width ? Math.ceil(labels.length / Math.max(1, Math.floor(width / 48))) : 1;

  const y = active === null ? 0 : Math.floor(active / series.length);
  const s = active === null ? 0 : active % series.length;
  const value = active === null ? null : series[s].values[y] ?? null;

  return (
    <div className="flex gap-2 pt-2">
      <YAxis ticks={scale.ticks} at={at} />
      <div className="min-w-0 flex-1" ref={ref}>
        <div className="relative" style={{ height: PLOT }} data-marks>
          {scale.ticks.map((t) => <div key={t} className={cn("absolute inset-x-0 border-t", t === 0 ? "border-hairline-strong" : "border-hairline")} style={{ bottom: at(t) + "%" }} />)}
          <div className="absolute inset-0 flex">
            {labels.map((label, li) => (
              <div key={li} className={cn("flex min-w-0 flex-1 justify-center", series.length > 1 ? "gap-0.5 px-1 @md:px-3" : "px-1 @md:px-2")}>
                {series.map((one, si) => {
                  const v = one.values[li] ?? null;
                  const i = li * series.length + si;
                  return (
                    <button key={si} {...mark(i)} aria-label={label + ", " + one.name + ": " + valueText(v, unit)} className="relative h-full max-w-12 min-w-0 flex-1 cursor-default focus-visible:outline-offset-0">
                      {v !== null && v !== 0 && (
                        <span
                          className={cn("absolute inset-x-0 min-h-px transition-opacity", v > 0 ? "rounded-t-[4px]" : "rounded-b-[4px]", grow && (v > 0 ? "grow-up" : "grow-down"), FILL[colorOf(chart, si, li)], faded(chart, si) && "opacity-35", active !== null && active !== i && "opacity-55")}
                          style={{ bottom: at(Math.min(v, 0)) + "%", height: Math.abs(at(v) - at(0)) + "%" }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          {active !== null && (
            <Tooltip tip={{ x: ((y + 0.5) / labels.length) * 100, y: PLOT * (1 - at(Math.max(value ?? 0, 0)) / 100), label: labels[y], rows: [{ name: series[s].name, value: valueText(value, unit), color: colorOf(chart, s, y) }] }} />
          )}
        </div>
        <div className="nums mt-2 flex text-ink-3" aria-hidden="true">
          {labels.map((l, i) => (
            <span key={i} title={l} className={cn("min-w-0 flex-1 text-center", stride > 1 ? "overflow-visible whitespace-nowrap" : "truncate px-0.5", chart.focus === l && "text-ink")}>
              {i % stride === 0 ? (stride > 1 && l.length > 7 ? l.slice(0, 6) + "…" : l) : ""}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
