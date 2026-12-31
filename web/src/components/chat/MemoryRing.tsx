// How full its memory is: a thin ring beside the model button, there only once the engine has said numbers.
// Quiet until it is mostly full; a click sums up now.
import { createContext, useContext } from "react";
import { useUi } from "@/app/ui";
import type { RunState } from "@/lib/run-state";
import { cn } from "@/lib/utils";

/** The numbers of the run on the screen. */
export const MemoryUse = createContext<RunState["usage"]>(null);

const AROUND = 2 * Math.PI * 7;

export function MemoryRing({ sessionId, running }: { sessionId: string | null; running: boolean }) {
  const use = useContext(MemoryUse);
  const { actions } = useUi();
  if (!sessionId || !use) return null;
  const percent = Math.min(100, Math.round((use.used / use.size) * 100));
  const words = percent + "% of its memory is full. When it is full it sums up and goes on.";
  return (
    <button
      type="button"
      aria-label={words}
      title={words}
      // It cannot sum up in the middle of its work, and the words stay readable.
      aria-disabled={running || undefined}
      data-tone={percent >= 70 ? "warn" : "quiet"}
      onClick={() => !running && void actions.compact(sessionId)}
      className={cn("grid size-8 shrink-0 place-items-center rounded-control pointer-coarse:size-11", percent >= 70 ? "text-warn" : "text-ink-3", !running && "hover:bg-track")}
    >
      <svg viewBox="0 0 18 18" className="size-4.5 -rotate-90" fill="none" strokeWidth="2" aria-hidden="true">
        <circle cx="9" cy="9" r="7" className="stroke-track" />
        <circle cx="9" cy="9" r="7" stroke="currentColor" strokeLinecap="round" strokeDasharray={(percent / 100) * AROUND + " " + AROUND} />
      </svg>
    </button>
  );
}