import { useEffect, useRef } from "react";
import { ArrowUp, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  running: boolean;
  busy: boolean;
  blocked: boolean;
};

export function Composer({ value, onChange, onSend, onStop, running, busy, blocked }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(220, Math.max(52, el.scrollHeight)) + "px";
  }, [value]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape" && running) {
      e.preventDefault();
      onStop();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!busy && !blocked && value.trim()) onSend();
    }
  };

  const hint = blocked
    ? "Choose a workspace to start."
    : running
      ? "Enter steers the running turn. Escape stops it."
      : "Enter sends. Shift+Enter adds a line.";

  return (
    <div className="shrink-0 border-t border-hairline bg-surface">
      <div className="mx-auto w-full max-w-[860px] px-4 pb-4 pt-3 sm:px-8">
        <Textarea
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          disabled={blocked}
          aria-label="Prompt"
          placeholder={blocked ? "Open a workspace first" : running ? "Steer the run while it works" : "Give Fleet a goal. It reads first, asks before editing, and leaves a proof."}
          className={cn(
            "block max-h-[220px] min-h-[52px] w-full resize-none rounded-xl border-hairline bg-board px-3 py-2.5 text-sm leading-5 text-ink placeholder:text-ink-3 focus-visible:border-icon focus-visible:ring-2 focus-visible:ring-blue focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
          )}
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="hidden text-xs leading-5 text-ink-3 sm:block">{hint}</p>
          <div className="ml-auto flex items-center gap-2">
            {running ? (
              <Button variant="destructive-outline" size="sm" onClick={onStop} disabled={blocked}>
                <Square className="size-3.5" aria-hidden="true" />
                Stop
              </Button>
            ) : null}
            <Button
              variant="default"
              size="sm"
              onClick={onSend}
              disabled={busy || blocked || !value.trim()}
              aria-label={running ? "Steer the run" : "Send the prompt"}
            >
              <ArrowUp className="size-4" aria-hidden="true" />
              {running ? "Steer" : "Send"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
