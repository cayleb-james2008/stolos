import { useEffect, useMemo, useRef, useState } from "react";
import { Cpu, Paperclip, Sparkles, Square, X } from "lucide-react";
import { toast } from "sonner";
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
import type { PromptImage } from "@/lib/types";

export type ComposerCommand = { name: string; description?: string };

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

function readImageFile(file: File): Promise<PromptImage> {
  return new Promise((resolve, reject) => {
    if (!IMAGE_TYPES.has(file.type)) {
      reject(new Error("Unsupported image type. Use PNG, JPEG, WebP or GIF."));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      reject(new Error("Each image must be 4 MB or smaller."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      if (comma < 0) {
        reject(new Error("Could not read that image."));
        return;
      }
      const image: PromptImage = { mimeType: file.type, data: result.slice(comma + 1) };
      if (file.name) image.name = file.name.slice(0, 120);
      resolve(image);
    };
    reader.readAsDataURL(file);
  });
}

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
  images?: PromptImage[];
  onAddImages?: (images: PromptImage[]) => void;
  onRemoveImage?: (index: number) => void;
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
  images = [],
  onAddImages,
  onRemoveImage,
}: Props) {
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
      {images.length ? (
        <div className="mb-2 flex flex-wrap gap-2" aria-label="Attached images">
          {images.map((img, i) => (
            <div key={i} className="relative overflow-hidden rounded-lg border border-hairline bg-surface">
              <img
                src={"data:" + img.mimeType + ";base64," + img.data}
                alt={img.name || "Attached image " + (i + 1)}
                className="h-16 w-16 object-cover"
              />
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                aria-label={"Remove attached image " + (i + 1)}
                onClick={() => onRemoveImage?.(i)}
                className="absolute right-0.5 top-0.5 bg-surface text-ink"
              >
                <X className="size-3" aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      <PromptInput
        onSubmit={() => {
          if (!busy && !blocked && hasContent) onSend();
        }}
        status={running ? "streaming" : "ready"}
        className={cn("kairos-card", blocked && "opacity-70", dragging && "ring-2 ring-ring")}
      >
        <PromptInputBody>
          <Sparkles className="mt-2 size-4 shrink-0 text-ink-3" aria-hidden="true" />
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
                    : "Give Fleet a goal. It reads first, asks before editing, and leaves a proof."
            }
            className="rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
          />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            <PromptInputButton
              type="button"
              onClick={() => {
                toast("Choose an image to attach");
                fileRef.current?.click();
              }}
              disabled={running || blocked || busy}
              aria-label="Attach image"
              title="Attach image"
            >
              <Paperclip className="size-3.5" aria-hidden="true" />
            </PromptInputButton>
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
              disabled={busy || blocked || !hasContent}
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
