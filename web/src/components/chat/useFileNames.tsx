// Typing "@" anywhere in a message lists the project's files by name; the one he picks goes in as its path.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { arrowTo, OptionList } from "@/components/ui/OptionList";
import { api } from "@/lib/api";
import { useRoom } from "./useSlash.tsx";

// An "@" that begins a word. In an address or a version ("me@x.com", "react@18") it does not.
const TOKEN = /(?:^|[\s([{])@([^\s@]*)$/;
// Nor where he names packages: "npm i -D @types/node".
const PACKAGES = /\b(?:npx|bunx|(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|remove|rm|uninstall|update|up|exec|dlx|create))(?:\s+(?:-[\w-]+|@[\w@/.^~-]+))*\s+@[^\s@]*$/;

export function useFileNames(text: string, setText: (text: string) => void, project: string | null, box: RefObject<HTMLTextAreaElement | null>, anchorRef: RefObject<HTMLElement | null>) {
  const [caret, setCaret] = useState(-1);
  const [got, setGot] = useState<{ query: string | null; files: string[] }>({ query: null, files: [] });
  const [at, setAt] = useState(0);
  const [closed, setClosed] = useState("");
  const wanted = useRef<number | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  const upto = caret < 0 ? "" : text.slice(0, caret);
  const query = project && !PACKAGES.test(upto) ? TOKEN.exec(upto)?.[1] ?? null : null;
  const start = query === null ? -1 : upto.length - query.length - 1;
  const here = start + ":" + query;

  useEffect(() => {
    setAt(0);
    if (query === null) return setGot({ query: null, files: [] });
    let gone = false;
    const give = (files: string[]) => !gone && setGot({ query, files });
    api<{ files: string[] }>("/api/projects/" + encodeURIComponent(project!) + "/files?q=" + encodeURIComponent(query))
      .then((r) => give(r.files), () => give([]));
    return () => {
      gone = true;
    };
  }, [query, project]);

  // Until the answer for these letters is in, only what still holds them is offered.
  const files = query === null || here === closed ? [] : got.query === query ? got.files : got.files.filter((f) => f.toLowerCase().includes(query.toLowerCase()));
  const options = files.map((path) => {
    const cut = path.lastIndexOf("/");
    return { id: path, label: path.slice(cut + 1), note: path.slice(0, Math.max(0, cut)) };
  });
  const picked = Math.min(at, Math.max(0, options.length - 1));
  const open = options.length > 0;
  const frame = useRoom(open, anchorRef, text);

  const take = ({ id }: { id: string }) => {
    const path = /\s/.test(id) ? '"' + id + '"' : id;
    const before = text.slice(0, start);
    const after = text.slice(caret);
    const gap = /^\s/.test(after) ? "" : " ";
    wanted.current = before.length + path.length + (gap || after.startsWith(" ") ? 1 : 0);
    setText(before + path + gap + after);
  };
  useLayoutEffect(() => {
    const to = wanted.current;
    if (to === null) return;
    wanted.current = null;
    box.current?.focus();
    box.current?.setSelectionRange(to, to);
    setCaret(to);
  }, [text]);

  // A click elsewhere closes it.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const on = e.target as Node;
      if (on !== box.current && !frameRef.current?.contains(on)) setClosed(here);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open, here]);

  /** Where the cursor stands: after each change of the words and each move of it. */
  const track = (el: HTMLTextAreaElement) => setCaret(el.selectionStart === el.selectionEnd ? el.selectionStart : -1);

  /** True when the key was the list's. */
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!open || e.nativeEvent.isComposing) return false;
    const next = arrowTo(e, "at", picked, options.length);
    if (next !== null) return setAt(next), true;
    if (e.key === "Escape") {
      e.preventDefault();
      return setClosed(here), true;
    }
    // A path he typed out whole is sent as it is.
    const whole = options[picked]!.id === query;
    if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey && !whole)) {
      e.preventDefault();
      return take(options[picked]!), true;
    }
    return false;
  };

  const field = open ? { "aria-autocomplete": "list" as const, "aria-controls": "at", "aria-activedescendant": "at-" + picked } : null;
  const list = open && (
    <div ref={frameRef} {...frame}>
      <OptionList id="at" label="Files" options={options} picked={picked} onMark={setAt} onPick={take} className="max-h-full w-full" />
    </div>
  );
  return { onKeyDown, track, field, list };
}
