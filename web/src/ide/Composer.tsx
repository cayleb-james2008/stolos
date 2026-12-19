import { useEffect, useMemo, useRef, useState } from "react";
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

export type ComposerCommand = { name: string; description?: string };

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  onOpenPalette: () => void;
  onCommand: (name: string) => void;
  commands: ComposerCommand[];
  running: boolean;
  busy: boolean;
  blocked: boolean;
  modelHint?: string;
};

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  onOpenPalette,
  onCommand,
  commands,
  running,
  busy,
  blocked,
  modelHint,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(220, Math.max(46, el.scrollHeight)) + "px";
  }, [value]);

  useEffect(() => {
    setDismissedFor(null);
  }, [value]);

  const slashQuery = useMemo(() => {
    const m = /^\/([A-Za-z0-9_-]*)$/.exec(value);
    return m ? m[1].toLowerCase() : null;
  }, [value]);

  const matches = useMemo(() => {
    if (slashQuery === null || dismissedFor === value || blocked || busy || running) return [];
    return commands
      .filter((c) => c.name.toLowerCase().includes(slashQuery))
      .slice(0, 8);
  }, [commands, slashQuery, dismissedFor, value, blocked, busy, running]);

  const menuOpen = matches.length > 0;
  const menuSelection = Math.min(menuIndex, Math.max(0, matches.length - 1));

  useEffect(() => {
    setMenuIndex(0);
  }, [slashQuery, commands]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      const el = wrapRef.current;
      if (el && !el.contains(e.target as Node)) setDismissedFor(value);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menuOpen, value]);

  const comboboxAria: React.TextareaHTMLAttributes<HTMLTextAreaElement> = {
    role: "combobox",
    "aria-autocomplete": "list",
    "aria-expanded": menuOpen,
    "aria-controls": menuOpen ? "composer-command-list" : undefined,
    "aria-activedescendant": menuOpen ? "composer-command-" + menuSelection : undefined,
  };

  const choose = (cmd: ComposerCommand) => {
    setDismissedFor(value);
    onCommand(cmd.name);
    requestAnimationFrame(() => ref.current?.focus());
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (menuOpen && !e.nativeEvent.isComposing) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMenuIndex((menuSelection + 1) % matches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMenuIndex((menuSelection - 1 + matches.length) % matches.length);
        return;
      }
      if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        choose(matches[menuSelection]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDismissedFor(value);
        return;
      }
    }
    if (e.key === "Escape" && running && !e.nativeEvent.isComposing) {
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
    <div ref={wrapRef} className="relative">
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
            {...comboboxAria}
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
      {menuOpen ? (
        <div
          id="composer-command-list"
          role="listbox"
          aria-label="Commands"
          className="absolute inset-x-0 bottom-full z-30 mb-2 overflow-hidden rounded-lg border border-hairline bg-surface p-1 shadow-lift"
        >
          {matches.map((c, i) => (
            <Button
              key={c.name}
              id={"composer-command-" + i}
              variant="ghost"
              role="option"
              aria-selected={i === menuSelection}
              onClick={() => choose(c)}
              onMouseEnter={() => setMenuIndex(i)}
              className={cn(
                "h-auto min-h-8 w-full justify-start gap-2 whitespace-normal rounded-md px-2 py-1.5 text-left text-sm font-normal",
                i === menuSelection ? "bg-track text-ink" : "text-ink-2",
              )}
            >
              <span className="font-mono text-ink">/{c.name}</span>
              {c.description ? (
                <span className="min-w-0 flex-1 truncate text-xs leading-5 text-ink-3">{c.description}</span>
              ) : null}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
