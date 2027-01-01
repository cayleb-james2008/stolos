// How full its memory is: a thin ring beside the model button, there only once the engine has said numbers.
// Quiet until it is mostly full. A click opens a small card; only its button sums up.
import { createContext, useContext, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Menu } from "@/components/ui/Menu";
import { useUi } from "@/app/ui";
import type { RunState } from "@/lib/run-state";
import { cn } from "@/lib/utils";

/** The numbers of the run on the screen. */
export const MemoryUse = createContext<RunState["usage"]>(null);

const AROUND = 2 * Math.PI * 7;
const count = (n: number) => Math.round(n).toLocaleString("en-US");

export function MemoryRing({ sessionId, running }: { sessionId: string | null; running: boolean }) {
  const use = useContext(MemoryUse);
  const { actions } = useUi();
  /** The run that is being summed up on his word. */
  const [summing, setSumming] = useState<string | null>(null);
  if (!sessionId || !use) return null;
  const percent = Math.min(100, Math.round((use.used / use.size) * 100));
  const words = percent + "% of its memory is full. When it is full the chat is summed up and it goes on.";
  const why = running ? "It is working. It can sum up when it is done." : summing === sessionId ? "It is summing up now." : null;
  const sum = () => {
    setSumming(sessionId);
    void actions.compact(sessionId).finally(() => setSumming(null));
  };
  const ring = (
    <span data-tone={percent >= 70 ? "warn" : "quiet"} className={percent >= 70 ? "text-warn" : "text-ink-3"}>
      <svg viewBox="0 0 18 18" className="size-4.5 -rotate-90" fill="none" strokeWidth="2" aria-hidden="true">
        <circle cx="9" cy="9" r="7" className="stroke-track" />
        <circle cx="9" cy="9" r="7" stroke="currentColor" strokeLinecap="round" strokeDasharray={(percent / 100) * AROUND + " " + AROUND} />
      </svg>
    </span>
  );
  return (
    <Menu id="memory-menu" label={words} title={words} triggerClass={cn("grid size-8 shrink-0 place-items-center rounded-control hover:bg-track pointer-coarse:size-11")} trigger={ring}>
      {(close) => (
        <div className="w-64 space-y-2 p-2">
          <p className="font-medium tabular-nums">{percent}% full: {count(use.used)} of {count(use.size)} tokens</p>
          <p className="text-meta text-ink-2">When it is full the chat is summed up and it goes on.</p>
          <Button size="md" disabled={why !== null} onClick={() => { close(); sum(); }}>Sum up this chat</Button>
          {why && <p className="text-xs text-ink-3">{why}</p>}
        </div>
      )}
    </Menu>
  );
}
