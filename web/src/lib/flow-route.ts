// Lines between measured boxes. Sideways runs stay in the gaps between rows, so no line crosses a box.
export type Box = { x: number; y: number; w: number; h: number };
export type Edge = { from: string; to: string; label?: string };
export type Drawn = { d: string; back: boolean; label?: { text: string; x: number; y: number; w: number } };
type Point = [number, number];
type Row = { top: number; bottom: number; boxes: Box[] };

export const LABEL_H = 18;
const labelWidth = (text: string) => Math.min(132, Math.ceil(text.length * 6.4) + 12);

function rowsOf(boxes: Box[]): Row[] {
  const rows: Row[] = [];
  for (const b of [...boxes].sort((a, c) => a.y - c.y)) {
    const row = rows.at(-1);
    if (row && b.y < row.bottom) {
      row.bottom = Math.max(row.bottom, b.y + b.h);
      row.boxes.push(b);
    } else rows.push({ top: b.y, bottom: b.y + b.h, boxes: [b] });
  }
  return rows;
}

/** The x nearest to "want" where a line can pass through a row. */
function freeX(row: Row, want: number, width: number): number {
  const clear = (x: number) => row.boxes.every((b) => x <= b.x - 6 || x >= b.x + b.w + 6);
  const tries = [want, ...row.boxes.flatMap((b) => [b.x - 8, b.x + b.w + 8])].filter((x) => x >= 2 && x <= width - 2 && clear(x));
  return tries.sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0] ?? width - 3;
}

/** A path through the points with rounded bends. */
function rounded(points: Point[], r = 8): string {
  const p = points.filter((pt, i) => i === 0 || pt[0] !== points[i - 1][0] || pt[1] !== points[i - 1][1]);
  let d = "M" + p[0].join(" ");
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const inLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const outLen = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const k = Math.min(r, inLen / 2, outLen / 2);
    const from = [b[0] - ((b[0] - a[0]) / inLen) * k, b[1] - ((b[1] - a[1]) / inLen) * k];
    const to = [b[0] + ((c[0] - b[0]) / outLen) * k, b[1] + ((c[1] - b[1]) / outLen) * k];
    d += "L" + from.join(" ") + "Q" + b.join(" ") + " " + to.join(" ");
  }
  return d + "L" + p.at(-1)!.join(" ");
}

export function routeEdges(boxes: Map<string, Box>, edges: Edge[], back: boolean[], width: number, gap: number): Drawn[] {
  const rows = rowsOf([...boxes.values()]);
  const rowOf = (b: Box) => rows.findIndex((r) => r.boxes.includes(b));
  const mid = (b: Box) => b.x + b.w / 2;
  const half = gap / 2;

  let loops = 0;
  const placed: Box[] = [...boxes.values()];
  const lines = edges.flatMap((e, i) => {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    if (!a || !b) return [];
    const from = rowOf(a);
    const to = rowOf(b);
    let points: Point[];
    if (back[i] || to <= from) {
      // Back up: out underneath, along the side, in from above.
      const side = width - 4 - 6 * loops++;
      const x1 = a.x + a.w - 14;
      const x2 = b.x + b.w - 14;
      const low = rows[from].bottom + half - 4;
      const high = rows[to].top - half + 4;
      points = [[x1, a.y + a.h], [x1, low], [side, low], [side, high], [x2, high], [x2, b.y]];
    } else {
      // One way out and one way in for each box, so lines that share an end share a stem.
      let x = mid(a);
      const end = mid(b);
      points = [[x, a.y + a.h]];
      for (let r = from + 1; r < to; r++) {
        const next = freeX(rows[r], end, width);
        if (Math.abs(next - x) > 0.5) points.push([x, rows[r].top - half], [next, rows[r].top - half]);
        x = next;
      }
      const turn = rows[to].top - half;
      if (Math.abs(end - x) < 6) points.push([x, b.y]);
      else points.push([x, turn], [end, turn], [end, b.y]);
    }
    return [{ points, text: e.label, back: back[i] || to <= from }];
  });
  return lines.map(({ points, text, back }, i): Drawn => {
    const others = lines.filter((_, j) => j !== i).map((l) => l.points);
    return { d: rounded(points), back, ...(text ? { label: labelSpot(points, text, placed, others, width, back) } : {}) };
  });
}


/** Whether any run of a line passes through the box. Every run is level or upright. */
const crosses = (line: Point[], c: Box) =>
  line.slice(1).some(([x, y], i) => Math.max(x, line[i][0]) > c.x && Math.min(x, line[i][0]) < c.x + c.w && Math.max(y, line[i][1]) > c.y && Math.min(y, line[i][1]) < c.y + c.h);

/**
 * A spot that covers no box, no other label and as few other lines as it can: just above the arrow head
 * first, so branches from one box stay apart, then along the line's own longest runs.
 */
function labelSpot(points: Point[], text: string, placed: Box[], others: Point[][], width: number, up: boolean) {
  const w = labelWidth(text);
  const end = points.at(-1)!;
  const along = (i: number, t: number): Point => [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t];
  const length = (i: number) => Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  const runs = points.map((_, i) => i).slice(1).sort((a, b) => length(b) - length(a));
  // A line back up is named on its long run along the top.
  const spots: Point[] = [up ? along(points.length - 2, 0.5) : [end[0], end[1] - 9 - LABEL_H / 2], ...runs.flatMap((i) => [0.5, 0.3, 0.7, 0.9, 0.1].map((t) => along(i, t)))];
  const boxAt = ([x, y]: Point): Box => ({ x: Math.min(width - w, Math.max(0, x - w / 2)), y: y - LABEL_H / 2, w, h: LABEL_H });
  const hits = (c: Box) => placed.some((p) => c.x < p.x + p.w + 2 && c.x + c.w + 2 > p.x && c.y < p.y + p.h + 1 && c.y + c.h + 1 > p.y);
  const open = spots.map(boxAt).filter((c) => !hits(c));
  const busy = (c: Box) => others.filter((l) => crosses(l, c)).length;
  const spot = open.sort((a, b) => busy(a) - busy(b))[0] ?? boxAt(spots[0]);
  placed.push(spot);
  return { text, x: spot.x, y: spot.y, w };
}
