import { lazy } from "react";
import { FleetThread } from "@/components/fleet/FleetThread";
import type { Transcript as TranscriptState } from "@/lib/reduce";

const ProofDetail = lazy(() => import("./ProofDetail").then((m) => ({ default: m.ProofDetail })));

type Props = {
  transcript: TranscriptState;
  onSendText: (text: string) => Promise<boolean | void>;
  onStop: () => void;
  onSuggestion: (text: string) => void;
  hasEarlier?: boolean;
  loadingEarlier?: boolean;
  onLoadEarlier?: () => void;
};

export function Transcript({ transcript, onSendText, onStop, onSuggestion, hasEarlier, loadingEarlier, onLoadEarlier }: Props) {
  return (
    <FleetThread
      transcript={transcript}
      onSendText={onSendText}
      onStop={onStop}
      onSuggestion={onSuggestion}
      renderProof={ProofDetail}
      hasEarlier={hasEarlier}
      loadingEarlier={loadingEarlier}
      onLoadEarlier={onLoadEarlier}
    />
  );
}
