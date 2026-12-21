import { lazy } from "react";
import { FleetThread } from "@/components/fleet/FleetThread";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import type { FleetEvent } from "@/lib/types";

const ProofDetail = lazy(() => import("./ProofDetail").then((m) => ({ default: m.ProofDetail })));

type Props = {
  transcript: TranscriptState;
  onSendText: (text: string) => Promise<boolean | void>;
  onStop: () => void;
  onSuggestion: (text: string) => void;
  hasEarlier?: boolean;
  loadingEarlier?: boolean;
  onLoadEarlier?: () => void;
  sessionId?: string;
  onReplayEvent?: (seq: number) => void;
  replayFocus?: FleetEvent | null;
  onCloseReplayEvent?: () => void;
};

export function Transcript({ transcript, onSendText, onStop, onSuggestion, sessionId, hasEarlier, loadingEarlier, onLoadEarlier, onReplayEvent, replayFocus, onCloseReplayEvent }: Props) {
  return (
    <FleetThread
      transcript={transcript}
      onSendText={onSendText}
      onStop={onStop}
      onSuggestion={onSuggestion}
      renderProof={ProofDetail}
      sessionId={sessionId}
      hasEarlier={hasEarlier}
      loadingEarlier={loadingEarlier}
      onLoadEarlier={onLoadEarlier}
      onReplayEvent={onReplayEvent}
      replayFocus={replayFocus}
      onCloseReplayEvent={onCloseReplayEvent}
    />
  );
}
