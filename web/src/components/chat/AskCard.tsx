// One thing waiting for his answer. In the chat: the whole command or diff. In the side panel: the
// question and its buttons, with the way to the detail.
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import { RankAvatar } from "@/components/avatar/RankAvatar";
import { OptionRows } from "@/components/pieces/Choices";
import { Button, oneClick } from "@/components/ui/Button";
import { DiffView } from "@/components/DiffView";
import { useUi } from "@/app/ui";
import { SIDE_COVERS } from "@/app/useSide";
import { toMessageBox, useMediaQuery } from "@/lib/hooks";
import { Markdown } from "@/lib/markdown";
import { fadeOut } from "@/lib/motion";
import { askerName, crewName } from "@/lib/people";
import type { AskState } from "@/lib/run-state";
import { SKIPPED } from "../../../../shared/skipped.ts";
import { cn } from "@/lib/utils";

const DELETES = /(^|[;&|\s])(rm|rmdir|shred|truncate)\s|git\s+(clean|reset\s+--hard|push\s+[^;&|]*(--force|-f\b))|\bdrop\s+(table|database)\b/i;

/** `next`: several things wait, and what he sends from the message box answers this one. */
export function AskCard({ ask, compact, next }: { ask: AskState; compact?: boolean; next?: boolean }) {
  const { actions, showAsk } = useUi();
  // Below this width the panel covers the chat, so it has to carry the command itself.
  const covering = useMediaQuery(SIDE_COVERS);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  /** His words could be a yes and could be a no. */
  const [unsure, setUnsure] = useState(false);
  const card = useRef<HTMLElement>(null);
  const answered = useRef(false);
  // The card he answered fades; one that is gone because he opened another run is just gone.
  // The keyboard goes on in the message box.
  useLayoutEffect(() => () => {
    if (!answered.current) return;
    fadeOut(card.current!);
    if (document.activeElement === document.body || card.current!.contains(document.activeElement)) toMessageBox();
  }, []);
  const deletes = DELETES.test(ask.command ?? "");
  const outside = ask.kind === "outside";
  const tool = ask.kind === "tool";
  const full = !compact;
  // A choice that needs a reason is a row of its own; a plain yes or no stays a button.
  const rows = full && ask.kind === "question" && ask.options.some((o) => o.text || o.pick);
  const during = async (work: Promise<boolean | "unsure">) => {
    setBusy(true);
    answered.current = true;
    const heard = await work;
    if (heard !== true) setBusy((answered.current = false));
    setUnsure(heard === "unsure");
  };
  const press = (choice: string) => void during(actions.press(ask, choice, text));
  const skips = ask.kind === "question" && ask.freeText;
  const skip = () => void during(actions.answer(ask.id, "reply", SKIPPED));
  const reply = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) void during(actions.reply(ask, text.trim()));
  };
  const who = askerName(ask.from);
  const grave = [(outside || tool) && (full ? (tool ? "Works on your computer, outside the box" : "Runs on your computer, outside the project") : "Outside the project"), deletes && "Deletes things"].filter(Boolean).join(". ");
  return (
    <section ref={card} {...oneClick} aria-label={crewName(who) + " asks: " + ask.title} data-ask={full ? ask.id : undefined} className="ask card space-y-3 p-4">
      <div className="flex items-start gap-3">
        <RankAvatar name={who} role={who === "coordinator" ? "coordinator" : undefined} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-meta text-ink-2">{crewName(who)} asks</p>
          <h3 className={cn("font-medium break-words", full && "text-[15px] leading-6")}>{ask.title}</h3>
        </div>
        {compact && (
          <Button variant="ghost" size="icon" aria-label="See it in the chat" title="See it in the chat" onClick={() => showAsk(ask.id)} className="-mt-1 -mr-1.5">
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </Button>
        )}
      </div>
      {grave && (
        <p className="flex items-start gap-2 text-meta text-bad">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {grave}
        </p>
      )}
      {/* Only a question may draw: next to a command to approve, its reason is words and nothing else. */}
      {(full || ask.command) && ask.detail && (ask.kind === "question" ? <div className="small-md"><Markdown text={ask.detail} /></div> : <p className="break-words text-ink-2">{ask.detail}</p>)}
      {ask.command && (full || covering) && <pre className="code">{ask.command}</pre>}
      {ask.diff && !full && !covering && <p className="font-mono text-xs break-all text-ink-2">{ask.diff.path}</p>}
      {ask.diff && (full || covering) && (
        <div className="space-y-1.5">
          <p className="font-mono text-xs break-all text-ink-2">{ask.diff.path}</p>
          <DiffView diff={ask.diff} />
        </div>
      )}
      {rows && <div className="pb-1"><OptionRows options={ask.options.map((o) => ({ title: o.label, text: o.text, pick: o.pick }))} off={busy} picked={() => false} onPick={(_, i) => press(ask.options[i]!.id)} /></div>}
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {!rows && ask.options.map((o) => (
          <Button key={o.id} size={compact ? "sm" : "md"} disabled={busy} variant={o.tone === "danger" ? "danger" : o.tone === "primary" ? "primary" : "outline"} onClick={() => press(o.id)}>
            {o.label}
          </Button>
        ))}
        {next && <p className="mr-auto text-meta text-ink-2">What you send answers this one</p>}
        {skips && <Button variant="ghost" size="sm" disabled={busy} onClick={skip} className="ml-auto text-ink-3">Skip</Button>}
      </div>
      {/* A question takes his words from the message box; a card that asks for his yes has its own field too. */}
      {full && ask.freeText && ask.kind !== "question" && (
        <form onSubmit={reply} className="flex gap-2">
          <input className="field" value={text} onChange={(e) => { setText(e.target.value); setUnsure(false); }} disabled={busy} aria-label={"Your answer to " + crewName(who)} placeholder="Or answer in your own words" />
          <Button size="md" type="submit" disabled={busy || !text.trim()}>Reply</Button>
        </form>
      )}
      {unsure && <p role="alert" className="text-warn">Is that a yes or a no? Press the button, and your words go along.</p>}
    </section>
  );
}