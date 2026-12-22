// The mark of Stolos: a grey pixel crown that stands on the page itself. Its band is the one signal of the
// screen: grey while nothing runs, a light running along it while the fleet works.
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

const ROWS = [
  "......hh......",
  ".hh...gg...hh.",
  ".gg..gggg..gg.",
  ".ggg.gggg.ggg.",
  ".gggggggggggg.",
  ".gbbbbbbbbbbg.",
  ".gggggggggggg.",
  ".mmmmmmmmmmmm.",
  "..mmmmmmmmmm..",
];
const FILL: Record<string, string> = { h: "fill-crown-tip", g: "fill-crown", m: "fill-crown-base", b: "fill-crown-band" };

/** Neighbouring pixels of one kind are one rectangle, so no seams show between them. */
const BLOCKS = ROWS.flatMap((row, y) => [...row.matchAll(/h+|g+|m+/g)].map((run) => ({ x: run.index, y, width: run[0].length, fill: FILL[run[0][0]!]! })));
const BAND = { y: 5, from: 2, count: 10 };
const STEP_MS = 90;

export function Crown({ size = 22, busy = false, className }: { size?: number; busy?: boolean; className?: string }) {
  const band = useRef<SVGGElement>(null);

  // A timer, not a CSS animation: eleven small repaints a second instead of a new frame every 16 ms.
  useEffect(() => {
    if (!busy || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let at = 0;
    const paint = () => {
      if (document.hidden) return;
      at = (at + 1) % (BAND.count + 4);
      [...band.current!.children].forEach((pixel, i) => ((pixel as SVGElement).style.opacity = String(Math.max(0, 1 - Math.abs(at - 2 - i) * 0.3))));
    };
    const timer = setInterval(paint, STEP_MS);
    return () => clearInterval(timer);
  }, [busy]);

  return (
    <svg width={size} height={Math.round((size * 9) / 14)} viewBox="0 0 14 9" shapeRendering="crispEdges" aria-hidden="true" data-busy={busy || undefined} className={cn("shrink-0", className)}>
      {BLOCKS.map((b) => <rect key={b.x + ":" + b.y} x={b.x} y={b.y} width={b.width} height="1" className={b.fill} />)}
      <rect x={BAND.from} y={BAND.y} width={BAND.count} height="1" className={FILL.b} />
      {busy && (
        <g ref={band} className="fill-accent">
          {Array.from({ length: BAND.count }, (_, i) => <rect key={i} x={BAND.from + i} y={BAND.y} width="1" height="1" />)}
        </g>
      )}
    </svg>
  );
}