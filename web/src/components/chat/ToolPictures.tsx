// Pictures that a tool sent back: small in the work line, big in a dialog on a click.
import { useState } from "react";
import { Dialog, DialogHead } from "@/components/ui/Dialog";
import { sessionUrl } from "@/lib/api";

export function ToolPictures({ sessionId, names }: { sessionId: string; names: string[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = open === null ? null : names[open];
  const src = (name: string) => sessionUrl(sessionId, "pictures/" + encodeURIComponent(name));
  return (
    <>
      <ul className="mt-1.5 flex flex-wrap items-start gap-2" aria-label="Pictures the tools sent">
        {names.map((name, i) => (
          <li key={name}>
            <button
              type="button"
              onClick={() => setOpen(i)}
              aria-label={"Open tool picture " + (i + 1) + " large"}
              className="block cursor-zoom-in overflow-hidden rounded-control border border-hairline bg-board"
            >
              <img src={src(name)} alt="Tool picture" loading="lazy" className="block max-h-16 w-auto" />
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={!!shown} onClose={() => setOpen(null)} label="Tool picture" width={1100}>
        {shown && (
          <>
            <DialogHead title="Tool picture" onClose={() => setOpen(null)} />
            <div className="grid min-h-0 place-items-center bg-board p-4">
              <img src={src(shown)} alt="Tool picture" className="max-h-[min(680px,calc(100dvh-112px))] max-w-full object-contain" />
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}
