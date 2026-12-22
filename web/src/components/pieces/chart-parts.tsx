// What every chart shares: colours, the legend, the tooltip and the table a screen reader gets.
import { valueText } from "@/lib/chart-scale";
import type { ChartPiece } from "@/lib/pieces";

export const FILL = ["bg-series-1", "bg-series-2", "bg-series-3", "bg-series-4", "bg-series-5", "bg-series-6"];
export const STROKE = ["stroke-series-1", "stroke-series-2", "stroke-series-3", "stroke-series-4", "stroke-series-5", "stroke-series-6"];
export const SVG_FILL = ["fill-series-1", "fill-series-2", "fill-series-3", "fill-series-4", "fill-series-5", "fill-series-6"];

/** Several series go in order, except that the one that matters takes the first colour. */
export function seriesColor(c: ChartPiece, i: number): number {
  const focus = c.series.findIndex((s) => s.name === c.focus);
  return focus < 0 ? i : i === focus ? 0 : i < focus ? i + 1 : i;
}
/** One series: the label that matters stands out. Several: each has its own colour. */
export function colorOf(c: ChartPiece, series: number, label: number): number {
  if (c.series.length > 1) return seriesColor(c, series);
  const focus = c.focus && c.labels.indexOf(c.focus);
  return typeof focus === "number" && focus >= 0 && focus !== label ? 1 : 0;
}
/** With several series, the ones that do not matter step back. */
export const faded = (c: ChartPiece, series: number) => c.series.length > 1 && !!c.focus && c.series.some((s) => s.name === c.focus) && c.series[series].name !== c.focus;

export function Legend({ chart }: { chart: ChartPiece }) {
  if (chart.series.length < 2) return null;
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1" aria-hidden="true">
      {chart.series.map((s, i) => (
        <li key={i} className="flex min-w-0 items-center gap-2 text-meta text-ink-2">
          <span className={"size-2 shrink-0 rounded-[2px] " + FILL[seriesColor(chart, i)]} />
          <span className="truncate">{s.name}</span>
        </li>
      ))}
    </ul>
  );
}

export type Tip = { x: number; y: number; label: string; rows: { name: string; value: string; color: number }[] };

/** x in percent of the plot, y in pixels from its top: the box sits above that point. */
export function Tooltip({ tip }: { tip: Tip }) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 w-max max-w-56 -translate-x-1/2 -translate-y-full rounded-control border border-hairline-strong bg-raised px-3 py-2 text-xs"
      style={{ left: "clamp(72px, " + tip.x + "%, calc(100% - 72px))", top: tip.y - 8 }}
    >
      <p className="truncate text-ink-3">{tip.label}</p>
      {tip.rows.map((r, i) => (
        <p key={i} className="mt-1 flex items-center gap-2">
          <span className={"size-2 shrink-0 rounded-[2px] " + FILL[r.color]} />
          <span className="min-w-0 flex-1 truncate text-ink-2">{r.name}</span>
          <span className="pl-2 font-medium tabular-nums">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

export function DataTable({ chart }: { chart: ChartPiece }) {
  return (
    <div className="sr-only">
      <table>
        <caption>{chart.title}</caption>
        <thead>
          <tr>
            <th scope="col">Label</th>
            {chart.series.map((s, i) => <th key={i} scope="col">{s.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {chart.labels.map((l, y) => (
            <tr key={y}>
              <th scope="row">{l}</th>
              {chart.series.map((s, i) => <td key={i}>{valueText(s.values[y] ?? null, chart.unit)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
