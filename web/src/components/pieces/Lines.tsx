// Lines and areas, drawn at the real width so strokes and dots stay true.
import { niceScale, place, valueText } from "@/lib/chart-scale";
import type { ChartPiece } from "@/lib/pieces";
import { cn } from "@/lib/utils";
import { faded, seriesColor, STROKE, SVG_FILL, Tooltip } from "./chart-parts.tsx";
import { PLOT, YAxis } from "./Columns.tsx";
import { useMarks, useWidth } from "./hooks.ts";

const PAD = 6;

export function Lines({ chart, grow }: { chart: ChartPiece; grow: boolean }) {
  const { labels, series, unit, kind } = chart;
  const scale = niceScale(series.flatMap((s) => s.values), kind === "area");
  const at = (v: number) => place(v, scale) * 100;
  const [ref, width] = useWidth<HTMLDivElement>();
  const n = labels.length;
  const x = (i: number) => (n === 1 ? width / 2 : PAD + (i * (width - 2 * PAD)) / (n - 1));
  const y = (v: number) => PLOT * (1 - at(v) / 100);
  const { active, mark } = useMarks(n);
  const fit = Math.max(2, Math.floor(width / (Math.min(12, Math.max(...labels.map((l) => l.length))) * 7.5 + 16)));
  // Every so many, counted back from the newest, so the gaps are equal and the last one is always named.
  const stride = Math.max(1, Math.ceil((n - 1) / (fit - 1)));
  const shown = labels.map((_, i) => i).filter((i) => (n - 1 - i) % stride === 0);

  // A gap in the values is a gap in the line.
  const runs = (values: (number | null)[]) =>
    labels.reduce<[number, number][][]>((out, _, i) => {
      const v = values[i] ?? null;
      if (v === null) out.push([]);
      else out.at(-1)!.push([x(i), y(v)]);
      return out;
    }, [[]]).filter((r) => r.length);
  const path = (run: [number, number][]) => run.map(([a, b], i) => (i ? "L" : "M") + a + " " + b).join("");
  const top = active === null ? 0 : Math.min(PLOT, ...series.map((s) => (s.values[active] == null ? PLOT : y(s.values[active]!))));

  return (
    <div className="flex gap-2 pt-2">
      <YAxis ticks={scale.ticks} at={at} />
      <div className="min-w-0 flex-1" ref={ref}>
        <div className="relative" style={{ height: PLOT }} data-marks>
          {scale.ticks.map((t) => <div key={t} className={cn("absolute inset-x-0 border-t", t === 0 ? "border-hairline-strong" : "border-hairline")} style={{ bottom: at(t) + "%" }} />)}
          {width > 0 && (
            <svg className="absolute inset-0 overflow-visible" width={width} height={PLOT} aria-hidden="true">
              {active !== null && <line x1={x(active)} x2={x(active)} y1={0} y2={PLOT} className="stroke-hairline-strong" />}
              <g className={grow ? "reveal" : undefined}>
                {series.map((s, si) => (
                  <g key={si} className={faded(chart, si) ? "opacity-60" : undefined}>
                    {runs(s.values).map((run, i) => (
                      <g key={i}>
                        {kind === "area" && <path d={path(run) + "L" + run.at(-1)![0] + " " + y(0) + "L" + run[0][0] + " " + y(0) + "Z"} className={cn("opacity-12", SVG_FILL[seriesColor(chart, si)])} />}
                        <path d={path(run)} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={STROKE[seriesColor(chart, si)]} />
                        {run.length === 1 && <circle cx={run[0][0]} cy={run[0][1]} r={3} className={SVG_FILL[seriesColor(chart, si)]} />}
                      </g>
                    ))}
                  </g>
                ))}
              </g>
              {active !== null && series.map((s, si) => s.values[active] != null && <circle key={si} cx={x(active)} cy={y(s.values[active]!)} r={4} strokeWidth={2} className={cn("stroke-surface", SVG_FILL[seriesColor(chart, si)])} />)}
            </svg>
          )}
          {width > 0 && labels.map((l, i) => (
            <button
              key={i}
              {...mark(i)}
              aria-label={l + ", " + series.map((s) => s.name + " " + valueText(s.values[i] ?? null, unit)).join(", ")}
              className="absolute inset-y-0 -translate-x-1/2 cursor-default focus-visible:outline-offset-0"
              style={{ left: x(i), width: n === 1 ? width : (width - 2 * PAD) / (n - 1) }}
            />
          ))}
          {active !== null && <Tooltip tip={{ x: (x(active) / width) * 100, y: top, label: labels[active], rows: series.map((s, i) => ({ name: s.name, value: valueText(s.values[active] ?? null, unit), color: seriesColor(chart, i) })) }} />}
        </div>
        <div className="nums relative mt-2 h-4 text-ink-3" aria-hidden="true">
          {width > 0 && shown.map((i) => (
            <span
              key={i}
              title={labels[i]}
              className={cn("absolute max-w-24 truncate", n > 1 && i === 0 ? "" : n > 1 && i === n - 1 ? "-translate-x-full" : "-translate-x-1/2", chart.focus === labels[i] && "text-ink")}
              style={{ left: n > 1 && i === 0 ? 0 : n > 1 && i === n - 1 ? width : x(i) }}
            >
              {labels[i]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
