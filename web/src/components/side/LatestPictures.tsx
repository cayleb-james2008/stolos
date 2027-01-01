// What it looks like now: the newest picture of this chat large, the ones before it small. A click opens them in full.
import { useState } from "react";
import { PictureDialog, pictureUrl } from "@/components/chat/ToolPictures";
import { clock } from "@/lib/format";
import { picturesOf } from "@/lib/side-view";
import type { RunState } from "@/lib/run-state";

const SMALL = 4;

export function LatestPictures({ run, sessionId }: { run: RunState; sessionId: string }) {
  const [at, setAt] = useState<number | null>(null);
  const shots = picturesOf(run);
  const [newest, ...before] = shots;
  if (!newest) return null;
  const names = shots.map((s) => s.name);
  // The picture fills its frame and is never cut: a tall one (a phone) stands whole in it, like a wide one.
  const frame = "relative block w-full cursor-zoom-in overflow-hidden rounded-control border border-hairline bg-board", whole = "absolute inset-0 size-full object-contain";
  return (
    <>
    <section aria-label="Latest pictures" className="card space-y-2.5 p-3">
      <div className="flex items-baseline gap-3 px-1 pt-0.5">
        <h3 className="min-w-0 flex-1 font-medium">Latest pictures</h3>
        <span className="shrink-0 text-meta text-ink-3 tabular-nums">{clock(newest.at)}</span>
      </div>
      <button type="button" aria-label="Open the newest picture large" onClick={() => setAt(0)} className={"h-56 " + frame}>
        <img src={pictureUrl(sessionId, newest.name)} alt="The newest picture" className={whole} />
      </button>
      {before.length > 0 && (
        <ul className="grid grid-cols-4 gap-2">
          {before.slice(0, SMALL).map((s, i) => (
            <li key={s.name}>
              <button type="button" aria-label={"Open picture " + (i + 2) + " large"} onClick={() => setAt(i + 1)} className={"h-16 " + frame}>
                <img src={pictureUrl(sessionId, s.name)} alt={"Picture " + (i + 2)} loading="lazy" className={whole} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
    <PictureDialog sessionId={sessionId} names={names} at={at} onAt={setAt} />
    </>
  );
}