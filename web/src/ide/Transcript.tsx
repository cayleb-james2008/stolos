import { FleetThread } from "@/components/fleet/FleetThread";
import type { Transcript as TranscriptState } from "@/lib/reduce";

type Props = {
  transcript: TranscriptState;
  onSendText: (text: string) => Promise<boolean | void>;
  onStop: () => void;
  onSuggestion: (text: string) => void;
};

export function Transcript({ transcript, onSendText, onStop, onSuggestion }: Props) {
  return <FleetThread transcript={transcript} onSendText={onSendText} onStop={onStop} onSuggestion={onSuggestion} />;
}
