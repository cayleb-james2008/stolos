import { useEffect, useRef } from "react";
import { Cpu, Sparkles, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  PromptInputButton,
} from "@/components/ai-elements/prompt-input";
import { cn } from "@/lib/utils";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  onOpenPalette: () => void;
  running: boolean;
  busy: boolean;
  blocked: boolean;
  modelHint?: string;
};

export function Composer({ value, onChange, onSend, onStop, onOpenPalette, running, busy, blocked, modelHint }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(220, Math.max(46, el.scrollHeight)) + "px";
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

  return (
    <PromptInput
      onSubmit={() => {
        if (!busy && !blocked && value.trim()) onSend();
      }}
      status={running ? "streaming" : "ready"}
      className={cn(blocked && "opacity-70")}
    >
      <PromptInputBody>
        <Sparkles className="mt-2 size-4 shrink-0 text-ink-3" aria-hidden="true" />
        <PromptInputTextarea
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          disabled={blocked}
          aria-label="Prompt"
          placeholder={blocked ? "Open a workspace first" : running ? "Steer the run while it works" : "Give Fleet a goal. It reads first, asks before editing, and leaves a proof."}
          className="rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
        />
      </PromptInputBody>
      <PromptInputFooter>
        <PromptInputTools>
          {modelHint ? (
            <PromptInputButton type="button" onClick={onOpenPalette} aria-label="Change model or permission mode">
              <Cpu className="size-3.5" aria-hidden="true" />
              <span className="font-mono">{modelHint}</span>
            </PromptInputButton>
          ) : null}
          <span className="hidden text-xs text-ink-3 md:inline">{running ? "Enter steers, Escape stops." : "Enter sends, Shift+Enter adds a line."}</span>
        </PromptInputTools>
        <div className="flex items-center gap-2">
          {running ? (
            <Button type="button" variant="destructive-outline" size="sm" onClick={onStop} disabled={blocked} className="h-8 rounded-xl px-3 text-xs">
              <Square className="size-3.5" aria-hidden="true" />
              Stop
            </Button>
          ) : null}
          <PromptInputSubmit
            disabled={busy || blocked || !value.trim()}
            status={running ? "streaming" : "ready"}
            className="h-8 rounded-xl px-3.5 text-sm font-medium"
          >
            {running ? "Steer" : "Send"}
          </PromptInputSubmit>
        </div>
      </PromptInputFooter>
    </PromptInput>
  );
}
