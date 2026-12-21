import { useEffect, useMemo, useRef, useState } from "react";
import { Cpu, Paperclip, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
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
import { ComposerAttachments, ComposerCommandMenu } from "./ComposerPieces";
import { MAX_IMAGES, readImageFile } from "./composerImages";
import type { ComposerCommand, ComposerProps as Props } from "@/lib/composerTypes";
export type { ComposerCommand } from "@/lib/composerTypes";
import type { PromptImage } from "@/lib/types";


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
  modeHint,
  images = [],
  onAddImages,
  onRemoveImage,
}: Props) {
  // Keep both composer controls in the first paint: connection loss must not
  // disable Attach image, and the model label can arrive after the first frame.
  const shownModelHint = modelHint?.trim() || "Model";
  const ref = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const dragCounterRef = useRef(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(220, Math.max(48, el.scrollHeight)) + "px";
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

  const addFiles = async (files: File[]) => {
    if (running || blocked || !onAddImages || !files.length) return;
    const room = MAX_IMAGES - images.length;
    if (room <= 0) {
      toast("At most " + MAX_IMAGES + " images per prompt");
      return;
    }
    if (files.length > room) toast("Only the first " + room + " images were added");
    const picked: PromptImage[] = [];
    for (const file of files.slice(0, room)) {
      try {
        picked.push(await readImageFile(file));
      } catch (e) {
        toast(String((e as Error).message || e));
      }
    }
    if (picked.length) onAddImages(picked);
  };

  const hasContent = Boolean(value.trim()) || images.length > 0;

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.items || [])
      .filter((item) => item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (files.length) {
      e.preventDefault();
      void addFiles(files);
    }
  };

  const onDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current += 1;
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    setDragging(true);
  };

  const onDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  };

  const onDragLeave = () => {
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setDragging(false);
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setDragging(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (!files.length) return;
    void addFiles(files);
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
      if (!busy && !blocked && hasContent) onSend();
    }
  };

  return (
    <div
      ref={wrapRef}
      className="relative"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="hidden"
        aria-label="Attach images"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          void addFiles(files);
        }}
      />
      <ComposerAttachments images={images} onRemoveImage={onRemoveImage} />
      <PromptInput
        onSubmit={() => {
          if (!busy && !blocked && hasContent) onSend();
        }}
        status={running ? "streaming" : "ready"}
        className={cn(blocked && "opacity-70", dragging && "ring-2 ring-ring")}
      >
        <PromptInputBody>
          <PromptInputTextarea
            ref={ref}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            rows={1}
            disabled={blocked}
            aria-label="Prompt"
            {...comboboxAria}
            placeholder={
              blocked
                ? "Open a workspace first"
                : running
                  ? "Steer the run while it works"
                  : images.length
                    ? "Describe these images, or send them as they are"
                    : "Give Fleet a goal"
            }
            className="rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
          />
        </PromptInputBody>
        <PromptInputFooter className="min-w-0">
          <PromptInputTools className="min-w-0 flex-1">
            <PromptInputButton
              type="button"
              onClick={() => {
                toast("Choose an image to attach");
                fileRef.current?.click();
              }}
              disabled={running || busy}
              aria-label="Attach image"
              title="Attach image"
              className="max-sm:h-11 max-sm:min-w-11"
            >
              <Paperclip className="size-4" aria-hidden="true" />
            </PromptInputButton>
            <PromptInputButton
              type="button"
              onClick={onOpenPalette}
              aria-label="Change model or permission mode"
              className="max-sm:h-11 max-sm:min-w-11 max-sm:shrink"
            >
              <Cpu className="size-4" aria-hidden="true" />
              <span className="truncate font-mono">{shownModelHint}</span>
              {modeHint ? (
                <span data-testid="composer-mode" className="shrink-0 text-ink-3">
                  · {modeHint}
                </span>
              ) : null}
            </PromptInputButton>
            <span className="hidden items-center gap-1.5 text-xs text-ink-3 md:inline-flex">
              <Kbd>Enter</Kbd>
              <span>{running ? "steer" : "send"}</span>
            </span>
          </PromptInputTools>
          <div className="flex shrink-0 items-center gap-2">
            {running ? (
              <Button type="button" variant="destructive-outline" size="sm" onClick={onStop} disabled={blocked} className="h-8 rounded-md px-3 text-xs max-sm:h-11 max-sm:min-w-11 max-sm:px-4">
                <Square className="size-3.5" aria-hidden="true" />
                Stop
              </Button>
            ) : null}
            <PromptInputSubmit
              disabled={busy || blocked || !hasContent}
              status={running ? "streaming" : "ready"}
              className="h-8 rounded-md px-3.5 text-sm font-medium max-sm:h-11 max-sm:min-w-11 max-sm:px-4"
            >
              {running ? "Steer" : "Send"}
            </PromptInputSubmit>
          </div>
        </PromptInputFooter>
      </PromptInput>
      <ComposerCommandMenu menuOpen={menuOpen} matches={matches} menuSelection={menuSelection} onChoose={choose} onHover={setMenuIndex} />
    </div>
  );
}
