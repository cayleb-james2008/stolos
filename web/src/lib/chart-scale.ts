// Round grid steps, number reading and number writing for charts and tables.
export type Scale = { min: number; max: number; ticks: number[] };

const clean = (n: number) => Number(n.toPrecision(12));

/** Three or four round steps that hold every value. "zero" keeps the zero line in view. */
export function niceScale(values: (number | null)[], zero = true): Scale {
  const real = values.filter((v): v is number => v !== null && Number.isFinite(v));
  let lo = real.length ? Math.min(...real) : 0;
  let hi = real.length ? Math.max(...real) : 0;
  // A line may leave zero out, but only when its values sit close together far from it.
  if (zero || (lo >= 0 && lo < hi / 2) || (hi <= 0 && hi > lo / 2)) {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  }
  if (lo === hi) {
    const pad = Math.abs(lo) / 10 || 1.5;
    if (lo === 0) hi = 3;
    else [lo, hi] = [lo - pad, hi + pad];
  }
  const rough = (hi - lo) / 4;
  let unit = 10 ** Math.floor(Math.log10(rough));
  for (;; unit *= 10) {
    for (const m of [1, 2, 2.5, 5]) {
      const step = m * unit;
      const min = clean(Math.floor(clean(lo / step)) * step);
      const max = clean(Math.ceil(clean(hi / step)) * step);
      const n = Math.round((max - min) / step);
      if (n <= 4) return { min, max, ticks: Array.from({ length: n + 1 }, (_, i) => clean(min + i * step)) };
    }
  }
}

/** Where a value sits, 0 at the bottom of the scale and 1 at the top. */
export const place = (v: number, s: Scale) => (v - s.min) / (s.max - s.min);

const short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 });
const long = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
export const tickText = (v: number) => short.format(v);

export function valueText(v: number | null, unit?: string): string {
  if (v === null) return "no value";
  const n = long.format(v);
  if (!unit) return n;
  if (/^[$€£]$/.test(unit)) return (v < 0 ? "-" : "") + unit + long.format(Math.abs(v));
  return unit === "%" || unit === "x" || unit === "×" ? n + unit : n + " " + unit;
}

const NUMBER = /^([-+−]?)\s*[$€£]?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(%|x|×|[a-zA-Zµ]{1,3}(?:\/[a-z]{1,3})?)?$/;
// Units of one kind sort against each other: 900 ms is less than 3.1 s.
const SIZE: Record<string, number> = {
  µs: 1e-6, ms: 1e-3, s: 1, min: 60, h: 3600,
  B: 1, b: 1, kB: 1e3, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, k: 1e3, K: 1e3, M: 1e6,
};

/** The number a table cell stands for, or null when it is words. */
export function cellNumber(cell: string | number): number | null {
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  const m = NUMBER.exec(cell.trim());
  if (!m) return null;
  const n = Number(m[2].replace(/,/g, "") + (m[3] ?? ""));
  const size = m[4] && Object.hasOwn(SIZE, m[4]) ? SIZE[m[4]] : 1;
  return (m[1] === "-" || m[1] === "−" ? -n : n) * size;
}

/** A column is numbers when every cell that says something is one. */
export function numericColumn(rows: (string | number)[][], i: number): boolean {
  const said = rows.map((r) => r[i] ?? "").filter((c) => !/^\s*[-–—]?\s*$/.test(String(c)));
  return said.length > 0 && said.every((c) => cellNumber(c) !== null);
}
