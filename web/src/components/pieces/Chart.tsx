import { useState } from "react";
import type { ChartPiece } from "@/lib/pieces";
import { Bars } from "./Bars.tsx";
import { DataTable, Legend } from "./chart-parts.tsx";
import { Columns } from "./Columns.tsx";
import { Figure } from "./Figure.tsx";
import { Lines } from "./Lines.tsx";
import { Share } from "./Share.tsx";

/** A few bars, or many long names, read better lying down. */
export const lying = (c: ChartPiece) => c.labels.length * c.series.length <= 3 || (c.labels.length > 8 && c.labels.some((l) => l.length > 8));

export function Chart({ chart, live }: { chart: ChartPiece; live: boolean }) {
  // Grows once, when it first appears, and never while it is still being written.
  const [grow] = useState(!live);
  const share = chart.kind === "donut";
  const Draw = share ? Share : chart.kind !== "bar" ? Lines : lying(chart) ? Bars : Columns;
  return (
    <Figure title={chart.unit && !share ? <>{chart.title} <span className="font-normal text-ink-3">{chart.unit}</span></> : chart.title} label={chart.title}>
      {!share && <Legend chart={chart} />}
      <Draw chart={chart} grow={grow} />
      <DataTable chart={chart} />
    </Figure>
  );
}
