import { useContext, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { Option } from "@/lib/pieces";
import { cn } from "@/lib/utils";
import { PieceContext } from "./context.ts";
import { Figure, useSend } from "./Figure.tsx";

export const wasChosen = (title: string, answered: string | null, many: boolean) => !!answered && (answered.trim() === title || (many && ("; " + answered.trim() + "; ").includes("; " + title + "; ")));

/** Answers under each other, each with its reason. A click on one is the answer, so it looks like a button;
 *  with "many" it ticks several. */
export function OptionRows({ options, many = false, picked, settled = false, off, onPick }: {
  options: Option[];
  many?: boolean;
  picked: (o: Option, i: number) => boolean;
  /** Answered already: what was not picked steps back. */
  settled?: boolean;
  off: boolean;
  onPick: (o: Option, i: number) => void;
}) {
  return (
    <ul className="space-y-1.5">
      {options.map((o, i) => {
        const on = picked(o, i);
        const body = (
          <>
            {many && (
              <span aria-hidden="true" className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-[4px] border", on ? "border-accent bg-accent text-surface" : "border-icon")}>
                {on && <Check className="size-3 [stroke-width:2.5]" />}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className={cn("font-medium", settled && !on && "text-ink-2")}>{o.title}</span>
                {o.pick && <span className="text-meta text-ink-3">Recommended</span>}
              </span>
              {o.text && <span className="mt-0.5 block text-meta text-ink-2">{o.text}</span>}
            </span>
            {!many && on && <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />}
          </>
        );
        const row = cn("flex min-h-11 w-full items-start gap-3 rounded-control border px-3 py-2.5 text-left transition-colors duration-(--press)", on ? "border-accent" : "border-hairline-strong", !off && "hover:border-icon hover:bg-board active:bg-track");
        return (
          <li key={i}>
            {many ? (
              <label className={cn(row, !off && "cursor-pointer", "has-focus-visible:outline-2 has-focus-visible:outline-accent")}>
                <input type="checkbox" className="sr-only" checked={on} disabled={off} onChange={() => onPick(o, i)} />
                {body}
              </label>
            ) : (
              <button type="button" className={row} disabled={off} aria-label={(on ? "Chosen: " : "") + o.title + (o.pick ? ", recommended" : "") + (o.text ? ". " + o.text : "")} onClick={() => onPick(o, i)}>
                {body}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Choices({ question, options, many = false }: { question: string; options: Option[]; many?: boolean }) {
  const { send, answered } = useContext(PieceContext);
  const say = useSend(send);
  const [ticked, setTicked] = useState<number[]>([]);
  const done = answered !== null;
  const off = done || !send;
  const count = ticked.filter((i) => i < options.length).length;

  return (
    <Figure title={question} label={question}>
      <OptionRows
        options={options}
        many={many}
        settled={done}
        off={off}
        picked={(o, i) => (done ? wasChosen(o.title, answered, many) : ticked.includes(i))}
        onPick={(o, i) => (many ? setTicked(ticked.includes(i) ? ticked.filter((t) => t !== i) : [...ticked, i]) : say(o.title))}
      />
      {many && !done && (
        <div className="mt-3 flex justify-end">
          <Button variant="primary" size="md" disabled={off || !count} onClick={() => say(options.filter((_, i) => ticked.includes(i)).map((o) => o.title).join("; "))}>
            {count ? "Send " + count + (count === 1 ? " choice" : " choices") : "Send choices"}
          </Button>
        </div>
      )}
    </Figure>
  );
}