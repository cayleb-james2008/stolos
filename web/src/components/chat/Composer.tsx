// The one box he types into. While the agent works it steers, and a button of its own stops the work.
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { ArrowUp, Paperclip, Square, X } from "lucide-react";
import { Button, oneClick } from "@/components/ui/Button";
import { useUi } from "@/app/ui";
import { KEY } from "@/app/shortcuts";
import { toMessageBox } from "@/lib/hooks";
import { MAX_IMAGES, readImage } from "@/lib/images";
import { errText } from "@/lib/api";
import { FRESH, NO_DRAFT, setDraft, useDraft } from "@/lib/drafts";
import { cn } from "@/lib/utils";
import { unsaid } from "../../../../opencode/gui/words.ts";
import { Pickers, type PendingChoice } from "./Pickers.tsx";
import { useSlash } from "./useSlash.tsx";
import { useFileNames } from "./useFileNames.tsx";
import type { Connections } from "@/app/useConnections";
import type { ConfigOption, PromptImage, SessionRec } from "@/lib/types";

export function Composer({ session, folder = null, running, helping, waits, options, connections, onError, onSend, pending, onPending }: {
  /** Null only before there is a run at all: the first words make one. */
  session: SessionRec | null;
  /** The project whose files "@" names. */
  folder?: string | null;
  running: boolean;
  /** It rests itself, and helpers it sent out still work. */
  helping?: boolean;
  /** A question waits for words of his, or something waits for his yes: what he sends can be the answer. */
  waits?: "answer" | "yes" | null;
  options: ConfigOption[];
  connections: Connections;
  onError: (text: string) => void;
  /** The start screen sends into the folder his words mean. */
  onSend?: (text: string, images: PromptImage[]) => Promise<boolean>;
  pending?: PendingChoice;
  onPending?: (next: PendingChoice) => void;
}) {
  const { actions } = useUi();
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const id = session?.id ?? FRESH;
  const { text, images } = useDraft(id);
  const put = (next: Parameters<typeof setDraft>[1]) => setDraft(id, next);
  const empty = !text.trim() && !images.length;
  const setText = (next: string) => put((now) => ({ ...now, text: next }));
  const slash = useSlash(text, setText, root);
  const names = useFileNames(text, setText, folder, box, root);

  // The cursor is at the end of what stands in the box when a run opens (not on a phone, where it would raise the keyboard).
  useEffect(() => {
    if (session && window.matchMedia("(pointer: fine)").matches) toMessageBox();
  }, [session?.id]);

  // "Say what is wrong" pressed and then nothing said: that is no draft, and it goes with him.
  useEffect(() => () => setDraft(id, (now) => (unsaid(now.text) === now.text ? now : { ...now, text: unsaid(now.text) })), [id]);

  const send = async () => {
    if (empty) return;
    box.current?.focus();
    const sent = (onSend ?? actions.send)(text, images);
    put(NO_DRAFT);
    // What could not be sent is back in the box, before anything he has typed since.
    if (!(await sent)) put((now) => ({ text: [text, now.text].filter(Boolean).join("\n"), images: [...images, ...now.images] }));
  };

  const add = async (files: File[]) => {
    if (!files.length) return;
    try {
      const next = await Promise.all(files.slice(0, MAX_IMAGES).map(readImage));
      // Reading takes a moment, and he goes on talking: they are added to what stands there by then.
      put((now) => {
        if (files.length > MAX_IMAGES - now.images.length) onError("At most " + MAX_IMAGES + " pictures at once.");
        return { text: now.text, images: [...now.images, ...next].slice(0, MAX_IMAGES) };
      });
    } catch (e) {
      onError(errText(e));
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (slash.onKeyDown(e) || names.onKeyDown(e)) return;
    // As in OpenCode, Escape where he types stops the work, whatever is open beside it.
    if (e.key === "Escape" && running && !e.nativeEvent.isComposing) return void actions.stop();
    if (e.key === "Escape" && !e.nativeEvent.isComposing) setText(unsaid(text));
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      void send();
    }
  };
  const onPaste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      e.preventDefault();
      void add(files);
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void add([...e.dataTransfer.files]);
  };

  return (
    <div
      ref={root}
      className={cn("composer", dragging && "border-accent bg-accent-soft")}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {slash.list}
      {names.list}
      {images.length > 0 && (
        <ul className="flex flex-wrap gap-2.5 px-2 pt-2">
          {images.map((img, i) => (
            <li key={i} className="relative">
              <img src={"data:" + img.mimeType + ";base64," + img.data} alt={img.name || "Picture " + (i + 1)} className="size-16 rounded-control border border-hairline object-cover" />
              <button type="button" aria-label={"Remove " + (img.name || "picture " + (i + 1))} onClick={() => put({ text, images: images.filter((_, x) => x !== i) })} className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border border-hairline-strong bg-surface text-ink-2 hover:text-ink">
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={box}
        rows={1}
        value={text}
        onChange={(e) => {
          // Never warm a no-project or unrouted start screen before project auto-routing settles.
          if (empty && session && !session.noProject && !onSend) actions.warm();
          names.track(e.target);
          setText(e.target.value);
        }}
        onSelect={(e) => names.track(e.currentTarget)}
        onKeyDown={onKeyDown}
        {...(names.field ?? slash.field)}
        onPaste={onPaste}
        aria-label="Message"
        placeholder={waits === "answer" ? "Your answer" : waits === "yes" ? "Yes, no, or something to add" : running ? "Add something while it works" : "Say what you want done"}
        className="block max-h-56 min-h-12 w-full resize-none bg-transparent px-3 pt-3 pb-2 text-[15px] leading-6 outline-none [field-sizing:content] pointer-coarse:text-base"
      />
      <div className="@container flex items-center gap-0.5">
        <input ref={file} type="file" multiple hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <Button variant="ghost" size="icon" aria-label="Add a picture" onClick={() => file.current?.click()}>
          <Paperclip className="size-4" aria-hidden="true" />
        </Button>
        <Pickers session={session} running={running} options={options} connections={connections} pending={pending} onPending={onPending} />
        {/* Its own button, there for as long as it works: what he types never turns Send or this into the other. */}
        {running && (
          <Button variant="outline" size="icon" aria-label="Stop" title={"Stop (Esc or " + KEY.stop + ")"} {...oneClick} onClick={() => void actions.stop()} className="rounded-card">
            <Square className="size-3 fill-current" aria-hidden="true" />
          </Button>
        )}
        {helping && !running && (
          <Button variant="outline" aria-label="Stop the helpers" {...oneClick} onClick={() => void actions.stopHelpers()} className="rounded-card">
            <Square className="size-3 fill-current" aria-hidden="true" />
            <span>Stop<span className="@max-[30rem]:hidden"> the helpers</span></span>
          </Button>
        )}
        <Button
          variant={empty ? "ghost" : "primary"}
          size="icon"
          aria-label="Send"
          disabled={empty}
          {...oneClick}
          onClick={() => void send()}
          className={cn("rounded-card", empty && "bg-track disabled:opacity-100")}
        >
          <ArrowUp className={cn("size-4", empty && "text-ink-3")} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
