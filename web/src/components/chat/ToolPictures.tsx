// Pictures that a tool sent back: small in the work line, big in a dialog on a click, where the arrow keys go through them.
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Dialog, DialogHead } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { sessionUrl } from "@/lib/api";

export const pictureUrl = (sessionId: string, name: string): string => sessionUrl(sessionId, "pictures/" + encodeURIComponent(name));

export function PictureDialog({ sessionId, names, at, onAt }: { sessionId: string; names: string[]; at: number | null; onAt: (at: number | null) => void }) {
  const shown = at === null ? null : names[at];
  const go = (by: number) => at !== null && onAt((at + by + names.length) % names.length);
  return (
    <Dialog open={!!shown} onClose={() => onAt(null)} label="Picture" width={1100}>
      {shown && (
        <div className="flex min-h-0 flex-col" onKeyDown={(e) => { const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (by && names.length > 1) { e.preventDefault(); go(by); } }}>
          <DialogHead title={names.length > 1 ? "Picture " + (at! + 1) + " of " + names.length : "Picture"} onClose={() => onAt(null)} />
          <div className="relative grid min-h-0 place-items-center bg-board p-4">
            <img src={pictureUrl(sessionId, shown)} alt="Picture" className="max-h-[min(760px,calc(100dvh-112px))] max-w-full object-contain" />
            {names.length > 1 && (
              <>
                <Button variant="outline" size="icon" aria-label="Picture before" onClick={() => go(-1)} className="absolute top-1/2 left-3 -translate-y-1/2"><ChevronLeft className="size-4" aria-hidden="true" /></Button>
                <Button variant="outline" size="icon" aria-label="Next picture" onClick={() => go(1)} className="absolute top-1/2 right-3 -translate-y-1/2"><ChevronRight className="size-4" aria-hidden="true" /></Button>
              </>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function ToolPictures({ sessionId, names }: { sessionId: string; names: string[] }) {
  const [at, setAt] = useState<number | null>(null);
  return (
    <>
      <ul className="mt-1.5 flex flex-wrap items-start gap-2" aria-label="Pictures the tools sent">
        {names.map((name, i) => (
          <li key={name}>
            <button type="button" onClick={() => setAt(i)} aria-label={"Open tool picture " + (i + 1) + " large"} className="block cursor-zoom-in overflow-hidden rounded-control border border-hairline bg-board">
              <img src={pictureUrl(sessionId, name)} alt="Tool picture" loading="lazy" className="block h-24 w-auto max-w-64 object-cover object-top" />
            </button>
          </li>
        ))}
      </ul>
      <PictureDialog sessionId={sessionId} names={names} at={at} onAt={setAt} />
    </>
  );
}