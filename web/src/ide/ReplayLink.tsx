import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Read-only link from a proof item into the exact replay event. Renders nothing for legacy records. */
export function ReplayLink({ seq, label, onClick }: { seq?: number; label: string; onClick?: (seq: number) => void }) {
  if (seq === undefined || !onClick) return null;
  return (
    <Button
      variant="ghost"
      size="xs"
      data-testid="replay-link"
      data-event-seq={seq}
      onClick={(e) => {
        e.stopPropagation();
        onClick(seq);
      }}
      aria-label={label + " in replay event " + seq}
      className="h-auto gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium leading-5 text-ink-3 hover:bg-track hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
    >
      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </Button>
  );
}
