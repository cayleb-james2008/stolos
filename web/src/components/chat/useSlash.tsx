// Typing "/" at the start of a message lists skills and commands, keeping the list inside the viewport.
import { useEffect, useLayoutEffect, useState, type KeyboardEvent, type RefObject } from "react";
import { arrowTo, OptionList, type Option } from "@/components/ui/OptionList";
import { api } from "@/lib/api";

const COMMANDS = [
  { name: "compact", description: "Free up its memory." },
  { name: "rename", description: "Rename this run." },
];
type Skill = { name: string; description: string };

export type SlashLayout = { place: "above" | "below"; maxHeight: number };

const EDGE_MARGIN = 16;
const MIN_ABOVE = 200;

/** Choose above or below the message box so the top item never clips off the viewport. */
export function computeSlashLayout(rect: { top: number; bottom: number }, viewportHeight: number): SlashLayout {
  const spaceAbove = Math.max(0, Math.floor(rect.top - EDGE_MARGIN));
  const spaceBelow = Math.max(0, Math.floor(viewportHeight - rect.bottom - EDGE_MARGIN));
  const cap = Math.max(120, Math.floor(viewportHeight * 0.4));
  const place: "above" | "below" = spaceAbove >= MIN_ABOVE || spaceAbove >= spaceBelow ? "above" : "below";
  const room = place === "above" ? spaceAbove : spaceBelow;
  return { place, maxHeight: Math.max(96, Math.min(cap, room)) };
}

/** Where a list beside the message box goes, and how tall it may be. */
export function useRoom(open: boolean, anchorRef: RefObject<HTMLElement | null> | undefined, text: string) {
  const [layout, setLayout] = useState<SlashLayout>({ place: "above", maxHeight: 320 });
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const el = anchorRef?.current;
      if (!el) return;
      setLayout(computeSlashLayout(el.getBoundingClientRect(), window.innerHeight));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open, anchorRef, text]);
  const place = layout.place === "above" ? "bottom-full mb-2" : "top-full mt-2";
  return { style: { maxHeight: layout.maxHeight + "px" }, className: "absolute inset-x-0 z-10 flex overflow-hidden rounded-card bg-surface shadow-float " + place };
}

// Asked for once, the first time he types "/".
let skills: Promise<Skill[]> | null = null;
const loadSkills = () => (skills ??= api<{ skills: Skill[]; commands?: Skill[] }>("/api/skills").then((r) => {
  const names = new Set(r.skills.map((s) => s.name));
  return [...r.skills, ...(r.commands ?? []).filter((c) => !names.has(c.name))];
}, () => ((skills = null), [])));

/** The first sentence, or nothing when the skill has no readable one. */
const firstSentence = (text: string) => (text.length < 3 ? "" : text.split(/(?<=[.!?])\s/)[0]!);

export function useSlash(text: string, setText: (text: string) => void, anchorRef?: RefObject<HTMLElement | null>) {
  const typed = /^\/([\w-]*)$/.exec(text)?.[1]?.toLowerCase();
  const [known, setKnown] = useState<Skill[]>([]);
  const [at, setAt] = useState(0);
  const [closed, setClosed] = useState("");

  useEffect(() => {
    if (typed !== undefined) void loadSkills().then(setKnown);
  }, [typed !== undefined]);
  useEffect(() => setAt(0), [typed]);

  const found = typed === undefined || text === closed ? [] : [...known, ...COMMANDS].filter((s) => s.name.toLowerCase().includes(typed));
  const options: (Option & { name: string })[] = found
    .sort((a, b) => Number(!a.name.startsWith(typed!)) - Number(!b.name.startsWith(typed!)))
    .map((s) => ({ id: s.name, name: s.name, label: "/" + s.name, note: firstSentence(s.description) }));
  const picked = Math.min(at, Math.max(0, options.length - 1));
  const open = options.length > 0;
  const take = (o: { name: string }) => setText("/" + o.name + " ");
  const frame = useRoom(open, anchorRef, text);

  /** True when the key was the list's. */
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!open) return false;
    const next = arrowTo(e, "slash", picked, options.length);
    if (next !== null) return setAt(next), true;
    if (e.key === "Escape") {
      e.preventDefault();
      return setClosed(text), true;
    }
    const whole = options[picked]!.name.toLowerCase() === typed;
    if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey && !whole)) {
      e.preventDefault();
      return take(options[picked]!), true;
    }
    return false;
  };

  const field = { "aria-autocomplete": "list" as const, "aria-controls": open ? "slash" : undefined, "aria-activedescendant": open ? "slash-" + picked : undefined };
  const list = open && (
    <div {...frame}>
      <OptionList id="slash" label="Skills and commands" options={options} picked={picked} onMark={setAt} onPick={take} className="max-h-full w-full" />
    </div>
  );
  return { onKeyDown, field, list };
}
