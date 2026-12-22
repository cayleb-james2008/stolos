// Typing "/" at the start of a message lists his skills, his commands and the two built-in commands, to start a job by name.
import { useEffect, useState, type KeyboardEvent } from "react";
import { arrowTo, OptionList, type Option } from "@/components/ui/OptionList";
import { api } from "@/lib/api";

const COMMANDS = [
  { name: "compact", description: "Free up its memory." },
  { name: "rename", description: "Rename this run." },
];
type Skill = { name: string; description: string };

// Asked for once, the first time he types "/".
let skills: Promise<Skill[]> | null = null;
const loadSkills = () => (skills ??= api<{ skills: Skill[]; commands?: Skill[] }>("/api/skills").then((r) => {
  const names = new Set(r.skills.map((s) => s.name));
  return [...r.skills, ...(r.commands ?? []).filter((c) => !names.has(c.name))];
}, () => ((skills = null), [])));

/** The first sentence, or nothing when the skill has no readable one. */
const firstSentence = (text: string) => (text.length < 3 ? "" : text.split(/(?<=[.!?])\s/)[0]!);

export function useSlash(text: string, setText: (text: string) => void) {
  const typed = /^\/([\w-]*)$/.exec(text)?.[1]?.toLowerCase();
  const [known, setKnown] = useState<Skill[]>([]);
  const [at, setAt] = useState(0);
  const [closed, setClosed] = useState("");
  useEffect(() => {
    if (typed !== undefined) void loadSkills().then(setKnown);
  }, [typed !== undefined]);
  useEffect(() => setAt(0), [typed]);

  const found = typed === undefined || text === closed ? [] : [...known, ...COMMANDS].filter((s) => s.name.toLowerCase().includes(typed));
  // Names that start with what he typed come first.
  const options: (Option & { name: string })[] = found
    .sort((a, b) => Number(!a.name.startsWith(typed!)) - Number(!b.name.startsWith(typed!)))
    .map((s) => ({ id: s.name, name: s.name, label: "/" + s.name, note: firstSentence(s.description) }));
  const picked = Math.min(at, Math.max(0, options.length - 1));
  const open = options.length > 0;
  const take = (o: { name: string }) => setText("/" + o.name + " ");

  /** True when the key was the list's. */
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!open) return false;
    const next = arrowTo(e, "slash", picked, options.length);
    if (next !== null) return setAt(next), true;
    if (e.key === "Escape") {
      e.preventDefault();
      return setClosed(text), true;
    }
    // A name already typed in full is sent by Enter, not completed.
    const whole = options[picked]!.name.toLowerCase() === typed;
    if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey && !whole)) {
      e.preventDefault();
      return take(options[picked]!), true;
    }
    return false;
  };

  const field = { "aria-autocomplete": "list" as const, "aria-controls": open ? "slash" : undefined, "aria-activedescendant": open ? "slash-" + picked : undefined };
  const list = open && (
    <OptionList id="slash" label="Skills and commands" options={options} picked={picked} onMark={setAt} onPick={take} className="absolute inset-x-0 bottom-full z-10 mb-2 max-h-[40dvh] rounded-card bg-surface shadow-float" />
  );
  return { onKeyDown, field, list };
}
