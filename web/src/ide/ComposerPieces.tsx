import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PromptImage } from "@/lib/types";

type CommandItem = { name: string; description?: string };

export function ComposerAttachments({
  images,
  onRemoveImage,
}: {
  images: PromptImage[];
  onRemoveImage?: (index: number) => void;
}) {
  return (
    images.length ? (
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
      ) : null
  );
}

export function ComposerCommandMenu({
  menuOpen,
  matches,
  menuSelection,
  onChoose,
  onHover,
}: {
  menuOpen: boolean;
  matches: CommandItem[];
  menuSelection: number;
  onChoose: (cmd: CommandItem) => void;
  onHover: (index: number) => void;
}) {
  return (
    menuOpen ? (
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
              onClick={() => onChoose(c)}
              onMouseEnter={() => onHover(i)}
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
      ) : null
  );
}
