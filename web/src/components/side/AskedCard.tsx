// What he asked for in this run, newest first, and how each of it stands. A click brings his words up in the chat.
import { useState } from "react";
import { Check, CircleSlash, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Chase, Dot } from "@/components/ui/Mark";
import { useUi } from "@/app/ui";
import { askedOf } from "@/lib/run-view";
import type { RunState } from "@/lib/run-state";
import { cn } from "@/lib/utils";
import { counted } from "../../../../opencode/gui/asked.ts";
import { STANDS, type Stands } from "../../../../opencode/gui/words.ts";

const AT_FIRST = 6;
const COLORS: Partial<Record<Stands, string>> = { failed: "text-bad", check: "text-bad", waits: "text-warn" };
const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

function Mark({ stands }: { stands: Stands }) {
  if (stands === "done") return <Check className="size-4 text-good" role="img" aria-label="Done" />;
  if (stands === "working") return <Chase />;
  if (stands === "waits") return <Dot tone="warn" label="Waits for you" />;
  return stands === "failed" || stands === "check" ? <X className="size-4 text-bad" aria-hidden="true" /> : <CircleSlash className="size-4 text-icon" aria-hidden="true" />;
}

/** `more`: he asked for more here than has been read, so nothing is counted. */
export function AskedCard({ run, more }: { run: RunState; more: boolean }) {
  const { find } = useUi();
  const [all, setAll] = useState(false);
  const asked = askedOf(run);
  if (!asked.length) return null;
  return (
    <section aria-label="What you asked for" className="card pb-1.5">
      <div className="flex items-baseline gap-3 px-4 pt-3.5 pb-1">
        <h3 className="min-w-0 flex-1 font-medium">What you asked for</h3>
        {!more && <span className="nums shrink-0 text-ink-3">{counted(asked)}</span>}
      </div>
      <ul className="px-1.5">
        {asked.slice(0, all ? undefined : AT_FIRST).map((a) => (
          <li key={a.id}>
            <button type="button" title="See it in the chat" onClick={() => find({ id: a.id })} className="row items-start gap-2.5 px-2.5 py-1.5">
              <span className="grid h-5 w-4 shrink-0 place-items-center"><Mark stands={a.stands} /></span>
              <span className="min-w-0 flex-1">
                <span className={cn("line-clamp-2 break-words", a.stands === "done" && "text-ink-2")}>{a.text}</span>
                {STANDS[a.stands] && <span className={cn("block text-meta", COLORS[a.stands] ?? "text-ink-2")}>{sentence(STANDS[a.stands])}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {asked.length > AT_FIRST && <Button variant="ghost" size="sm" onClick={() => setAll(!all)} className="ml-2">{all ? "Show fewer" : "Show all " + asked.length}</Button>}
    </section>
  );
}