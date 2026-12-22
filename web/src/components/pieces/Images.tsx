import { useContext, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogHead } from "@/components/ui/Dialog";
import type { Shot } from "@/lib/pieces";
import { projectUrl } from "@/lib/project-url";
import { PieceContext } from "./context.ts";
import { Figure } from "./Figure.tsx";

export function Images({ title, items }: { title?: string; items: Shot[] }) {
  const { base, root } = useContext(PieceContext);
  const [open, setOpen] = useState<number | null>(null);
  const [broken, setBroken] = useState<Record<string, true>>({});
  const [ratio, setRatio] = useState<Record<string, number>>({});
  const all = items.map((s) => ({ ...s, src: projectUrl(s.path, base, root), name: s.caption ?? s.path.split("/").pop()! }));
  const good = all.filter((s) => s.src && !broken[s.src]);
  const shown = open === null ? null : good[open];
  const turn = (by: number) => setOpen((i) => (i === null ? i : (i + by + good.length) % good.length));
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    turn(e.key === "ArrowLeft" ? -1 : 1);
  };

  return (
    <Figure title={title} label={title ?? "Pictures"}>
      {/* Rows of one height per picture's shape: wide ones take more of the row, none is cropped. */}
      <ul className="flex list-none flex-wrap items-start gap-3">
        {all.map((s, i) => {
          if (!s.src || broken[s.src]) return <li key={i} className="w-full text-meta break-all text-ink-3">Picture not available: {s.path}</li>;
          const r = ratio[s.src] ?? 1.5;
          return (
            <li key={i} className="min-w-0" style={{ flex: r + " 1 " + Math.round(r * 144) + "px", maxWidth: Math.round(r * (items.length > 1 ? 260 : 384)) }}>
              <button type="button" onClick={() => setOpen(good.findIndex((g) => g.src === s.src))} aria-label={"Open " + s.name + " large"} className="block w-full cursor-zoom-in overflow-hidden rounded-control border border-hairline bg-board">
                <img
                  src={s.src}
                  alt={s.name}
                  loading="lazy"
                  className="block h-auto w-full"
                  onLoad={(e) => {
                    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                    if (w && h) setRatio((all) => ({ ...all, [s.src!]: Math.min(3, Math.max(0.4, w / h)) }));
                  }}
                  onError={() => setBroken((b) => ({ ...b, [s.src!]: true }))}
                />
              </button>
              {s.caption && <p className="mt-1 text-meta break-words text-ink-2">{s.caption}</p>}
            </li>
          );
        })}
      </ul>
      <Dialog open={!!shown} onClose={() => setOpen(null)} label={shown?.name ?? "Picture"} width={1100}>
        {shown && (
          <div className="flex min-h-0 flex-col" onKeyDown={onKeyDown}>
            <DialogHead title={shown.name} onClose={() => setOpen(null)}>
              {good.length > 1 && (
                <>
                  <span className="nums text-ink-3">{open! + 1} of {good.length}</span>
                  <Button variant="ghost" size="icon" aria-label="Previous picture" onClick={() => turn(-1)}><ChevronLeft className="size-4" aria-hidden="true" /></Button>
                  <Button variant="ghost" size="icon" aria-label="Next picture" onClick={() => turn(1)}><ChevronRight className="size-4" aria-hidden="true" /></Button>
                </>
              )}
            </DialogHead>
            <div className="grid min-h-0 place-items-center bg-board p-4">
              <img src={shown.src!} alt={shown.name} className="max-h-[min(680px,calc(100dvh-112px))] max-w-full object-contain" />
            </div>
          </div>
        )}
      </Dialog>
    </Figure>
  );
}
