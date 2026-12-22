// Boxes in rows, laid out by the browser; the lines are drawn from where the boxes really are.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { layoutFlow } from "@/lib/flow-layout";
import { LABEL_H, routeEdges, type Box, type Drawn } from "@/lib/flow-route";
import type { FlowEdge, FlowNode } from "@/lib/pieces";
import { Figure } from "./Figure.tsx";

export function Flow({ title, nodes, edges }: { title?: string; nodes: FlowNode[]; edges: FlowEdge[] }) {
  const layout = useMemo(() => layoutFlow(nodes.map((n) => n.id), edges), [nodes, edges]);
  const ref = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<{ lines: Drawn[]; w: number; h: number }>({ lines: [], w: 0, h: 0 });
  const gap = edges.some((e) => e.label) ? 60 : 32;
  const back = edges.filter((_, i) => layout.back[i]);
  const loops = back.length;
  // Room above and below only where a line back up goes round the first or the last row.
  const above = back.some((e) => layout.layers[0].includes(e.to));
  const below = back.some((e) => layout.layers.at(-1)!.includes(e.from));
  const byId = new Map(nodes.map((n) => [n.id, n]));

  useLayoutEffect(() => {
    const root = ref.current!;
    const measure = () => {
      const boxes = new Map<string, Box>();
      for (const el of root.querySelectorAll<HTMLElement>("[data-node]")) boxes.set(el.dataset.node!, { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
      setDrawn({ lines: routeEdges(boxes, edges, layout.back, root.offsetWidth, gap), w: root.offsetWidth, h: root.offsetHeight });
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(root);
    root.querySelectorAll("[data-node]").forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, [layout, edges, gap]);

  return (
    <Figure title={title} label={title ?? "Diagram"}>
      <div ref={ref} className="relative" style={{ paddingInline: 8 + 6 * loops, paddingBottom: below ? gap / 2 : 0, paddingTop: above ? gap / 2 : 0 }}>
        <svg className="pointer-events-none absolute inset-0 overflow-visible text-icon" width={drawn.w} height={drawn.h} aria-hidden="true">
          <defs>
            <marker id="flow-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M1 1L7 4L1 7" fill="none" stroke="context-stroke" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>
          {drawn.lines.map((l, i) => <path key={i} d={l.d} fill="none" stroke="currentColor" strokeWidth={1.25} strokeDasharray={l.back ? "4 4" : undefined} markerEnd="url(#flow-head)" />)}
        </svg>
        {layout.layers.map((layer, y) => (
          <div key={y} className="flex flex-wrap items-stretch justify-center gap-x-3 @md:gap-x-4" style={{ marginTop: y ? gap : 0, rowGap: gap }}>
            {layer.map((id) => (
              <div key={id} data-node={id} className="flex max-w-56 min-w-22 flex-col justify-center rounded-control border border-hairline-strong bg-surface px-3 py-2 text-center break-words @md:min-w-28">
                <p className="text-sm font-medium">{byId.get(id)!.label}</p>
                {byId.get(id)!.note && <p className="mt-0.5 text-meta text-ink-2">{byId.get(id)!.note}</p>}
              </div>
            ))}
          </div>
        ))}
        {drawn.lines.map((l, i) => l.label && (
          <span key={i} aria-hidden="true" title={l.label.text} className="absolute truncate rounded-[4px] bg-surface px-1 text-center text-xs text-ink-2" style={{ left: l.label.x, top: l.label.y, width: l.label.w, height: LABEL_H, lineHeight: LABEL_H + "px" }}>
            {l.label.text}
          </span>
        ))}
        <ul className="sr-only">
          {edges.map((e, i) => <li key={i}>{byId.get(e.from)!.label} leads to {byId.get(e.to)!.label}{e.label ? ": " + e.label : ""}</li>)}
        </ul>
      </div>
    </Figure>
  );
}
