// The plain rows of the chat. Each is memoized, so streaming words redraw only the paragraph they belong to.
import { memo } from "react";
import { CircleAlert, FileText, Info, Reply } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Copy } from "@/components/ui/Copy";
import { useUi } from "@/app/ui";
import { Markdown } from "@/lib/markdown";
import type { AskState, Item } from "@/lib/run-state";
import { SKIPPED } from "../../../../shared/skipped.ts";

type Mine = Extract<Item, { kind: "you" }>;

/** Only for a message that has not left for the engine yet. */
function TakeBack({ item, sessionId }: { item: Mine; sessionId: string }) {
  const { actions } = useUi();
  return (
    <Button variant="ghost" size="sm" title="Take it out of the queue and put it back into the message box" onClick={() => void actions.takeBack(sessionId, item.add!, item.text, item.images)}>
      Take back
    </Button>
  );
}

export const You = memo(function You({ item, sessionId }: { item: Mine; sessionId: string }) {
  return (
    <div className="flex flex-col items-end gap-2">
      {item.images && (
        <ul className="flex flex-wrap justify-end gap-2">
          {item.images.map((img, i) => (
            <li key={i}>
              <img src={"data:" + img.mimeType + ";base64," + img.data} alt={img.name || "Attached picture " + (i + 1)} loading="lazy" className="max-h-48 max-w-72 rounded-card border border-hairline" />
            </li>
          ))}
        </ul>
      )}
      {item.files && (
        <ul aria-label="Attached files" className="flex max-w-[85%] flex-wrap justify-end gap-2">
          {item.files.map((name, i) => (
            <li key={i} className="flex min-w-0 items-center gap-2 rounded-card border border-hairline px-3 py-2">
              <FileText className="size-4 shrink-0 text-icon" aria-hidden="true" />
              <span className="truncate">{name}</span>
            </li>
          ))}
        </ul>
      )}
      {item.text && (
        // Copy stands beside the bubble, so it takes no line of its own.
        <div className="group/mine flex max-w-[85%] items-end gap-1">
          <Copy text={() => item.text} label="Copy your message" className="transition-opacity focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/mine:opacity-100" />
          <p className="min-w-0 rounded-2xl rounded-br-chip bg-track px-4 py-2.5 text-[15px] leading-6 break-words whitespace-pre-wrap">{item.text}</p>
        </div>
      )}
      {item.waits && (
        <div className="flex items-center gap-2 text-meta text-ink-2">
          <span title="The agent has not taken this in yet">Waiting</span>
          {item.held && item.add && <TakeBack item={item} sessionId={sessionId} />}
        </div>
      )}
    </div>
  );
});

// Old logs carry a block the engine once had to write for the app; it was never meant to be read.
const OLD_BLOCK = /<done_contract>[\s\S]*?(<\/done_contract>|$)/g;

/** What of an agent's words is meant to be read. */
export const plainSaid = (text: string): string => text.replace(OLD_BLOCK, "").trim();

export const Agent = memo(function Agent({ text }: { text: string }) {
  const said = plainSaid(text);
  return said ? <Markdown text={said} /> : null;
});

export const Answered = memo(function Answered({ ask }: { ask: AskState }) {
  const done = ask.done!;
  const chosen = (done.text !== SKIPPED && done.text) || ask.options.find((o) => o.id === done.choice)?.label;
  return (
    <p className="flex items-start gap-2 text-meta text-ink-2">
      <Reply className="mt-0.5 size-4 shrink-0 text-icon" aria-hidden="true" />
      <span className="min-w-0 break-words">{chosen ? <>{done.by === "you" ? "You answered" : "Stolos answered"} <span className="font-medium text-ink">{chosen}</span> to: {ask.title}</> : <>{done.by === "you" ? "You skipped: " : "Not answered: "}{ask.title}</>}</span>
    </p>
  );
});

const NOTICE = { error: "text-bad", warn: "text-warn", info: "text-ink-2" };

export function Notice({ text, tone }: { text: string; tone: "info" | "warn" | "error" }) {
  const Icon = tone === "info" ? Info : CircleAlert;
  return (
    <p className={"flex items-start gap-2 text-meta " + NOTICE[tone]}>
      <Icon className={"mt-0.5 size-4 shrink-0 " + (tone === "info" ? "text-icon" : "")} aria-hidden="true" />
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}