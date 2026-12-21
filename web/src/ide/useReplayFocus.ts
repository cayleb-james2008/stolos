import { useCallback, useEffect, useState, type MutableRefObject } from "react";
import { toast } from "sonner";
import type { FleetEvent } from "@/lib/types";

export type ReplayFocus = { sessionId: string; seq: number; event: FleetEvent };

/** Read-only replay focus: only resolves an event from the currently open run. */
export function useReplayFocus(
  resolveReplayEvent: (seq: number) => Promise<FleetEvent | null>,
  activeSessionRef: MutableRefObject<string | null>,
  activeSessionId: string | null,
) {
  const [replayFocus, setReplayFocus] = useState<ReplayFocus | null>(null);
  useEffect(() => {
    setReplayFocus((prev) => (prev && prev.sessionId === activeSessionId ? prev : null));
  }, [activeSessionId]);
  const onReplayEvent = useCallback(
    async (seq: number) => {
      const sid = activeSessionRef.current;
      if (!sid) return;
      const event = await resolveReplayEvent(seq);
      if (!event || event.sessionId !== sid) {
        setReplayFocus(null);
        toast("Replay event #" + seq + " is not part of this run.");
        return;
      }
      setReplayFocus({ sessionId: sid, seq, event });
    },
    [resolveReplayEvent, activeSessionRef],
  );
  const onCloseReplayEvent = useCallback(() => setReplayFocus(null), []);
  return { replayFocus, onReplayEvent, onCloseReplayEvent };
}
