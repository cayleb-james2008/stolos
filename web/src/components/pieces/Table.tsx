import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cellNumber, numericColumn } from "@/lib/chart-scale";
import { withoutMarks } from "@/lib/format";
import type { Cell } from "@/lib/pieces";
import { cn } from "@/lib/utils";
import { Figure } from "./Figure.tsx";

const SHOWN = 10;
const EDGE = 32;
type Sort = { column: number; down: boolean } | null;

export function sortRows(rows: Cell[][], sort: Sort, numeric: boolean, plain: (c: Cell) => string): Cell[][] {
  if (!sort) return rows;
  const by = sort.column;
  const way = sort.down ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (!numeric) return way * plain(a[by] ?? "").localeCompare(plain(b[by] ?? ""), undefined, { numeric: true });
    const x = cellNumber(plain(a[by] ?? ""));
    const y = cellNumber(plain(b[by] ?? ""));
    // Empty cells stay at the end either way.
    return x === null || y === null ? Number(x === null) - Number(y === null) : way * (x - y);
  });
}

/** render draws a cell that carries inline marks; the marks do not count when sorting. */
export function Table({ title, columns, rows, left, render }: { title?: string; columns: string[]; rows: Cell[][]; left?: number; render?: (text: string, key: string) => ReactNode }) {
  const [sort, setSort] = useState<Sort>(null);
  const [all, setAll] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ left: false, right: false });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setFade((was) => (was.left === left && was.right === right ? was : { left, right }));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    if (el.firstElementChild) watch.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", measure);
      watch.disconnect();
    };
  }, []);
  const mask = fade.left && fade.right
    ? `linear-gradient(to right, transparent, #000 ${EDGE}px, #000 calc(100% - ${EDGE}px), transparent)`
    : fade.left
      ? `linear-gradient(to right, transparent, #000 ${EDGE}px)`
      : fade.right
        ? `linear-gradient(to right, #000 calc(100% - ${EDGE}px), transparent)`
        : "none";
  const edge = fade.left && fade.right ? "both" : fade.left ? "left" : fade.right ? "right" : "none";
  const plain = (c: Cell) => (render ? withoutMarks(String(c)) : String(c));
  const draw = (c: Cell, key: string) => (render ? render(String(c), key) : c);
  const numbers = columns.map((_, i) => numericColumn(rows.map((r) => r.map(plain)), i));
  // A lone column of numbers would sit far from its own heading on the right.
  const right = numbers.map((n) => n && columns.length > 1);
  const sorted = sortRows(rows, sort, !!sort && numbers[sort.column], plain);
  const visible = all || rows.length <= SHOWN + 2 ? sorted : sorted.slice(0, SHOWN);
  const press = (i: number) => setSort(sort?.column !== i ? { column: i, down: false } : sort.down ? null : { column: i, down: true });

  return (
    <Figure title={title} label={title ?? "Table"}>
      <div ref={scroller} data-fade={edge} style={{ maskImage: mask, WebkitMaskImage: mask }} className="-my-1 overflow-x-auto" tabIndex={0} role="region" aria-label={(title ?? "Table") + ", scrolls sideways"}>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              {columns.map((c, i) => {
                const on = sort?.column === i;
                const Arrow = sort?.down ? ArrowDown : ArrowUp;
                return (
                  <th key={i} scope="col" aria-sort={on ? (sort.down ? "descending" : "ascending") : "none"} className={cn("border-b border-hairline-strong p-0 pr-4 align-bottom font-normal last:pr-0", right[i] ? "text-right" : "text-left")}>
                    <button type="button" onClick={() => press(i)} className={cn("relative inline-flex min-h-8 items-center gap-1 py-1 text-meta whitespace-nowrap pointer-coarse:min-h-11", on ? "text-ink" : "text-ink-2 hover:text-ink")}>
                      {/* The arrow hangs in the gap, so a heading lines up with its numbers. */}
                      {draw(c, "h" + i)}
                      {on && <Arrow className={cn("absolute size-3", right[i] ? "right-full mr-1" : "left-full ml-1")} aria-hidden="true" />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((r, y) => (
              <tr key={y} className="border-b border-hairline last:border-0">
                {columns.map((_, i) => (
                  <td key={i} className={cn("py-2 pr-4 align-top last:pr-0", numbers[i] ? cn("whitespace-nowrap tabular-nums", right[i] && "text-right") : plain(r[i] ?? "").length > 28 ? "min-w-40 @md:min-w-56" : "whitespace-nowrap")}>
                    {draw(r[i] ?? "", y + "-" + i)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > SHOWN + 2 && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="tap mt-2 -mb-1 flex min-h-8 items-center text-meta text-ink-2 hover:text-ink">
          {all ? "Show fewer" : "Show all " + rows.length}
        </button>
      )}
      {!!left && <p className="mt-2 text-meta text-ink-3">{left} more rows were left out.</p>}
    </Figure>
  );
}
