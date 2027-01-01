// What went wrong, or what he should know, over the message box, until he has read it.
import { useRef } from "react";
import { X } from "lucide-react";
import { usePresence } from "@/lib/motion";

export function ErrorNote({ text, quiet, onClose }: { text: string; /** Nothing went wrong. */ quiet?: boolean; onClose: () => void }) {
  const how = usePresence(Boolean(text));
  const kept = useRef(text);
  if (text) kept.current = text;
  if (!how) return null;
  return (
    <div role="alert" data-how={how} className={"comes mb-2 flex max-w-full items-start gap-2 rounded-card border py-2 pr-2 pl-4 text-left " + (quiet ? "border-hairline-strong bg-surface text-ink" : "border-bad-line bg-bad-soft text-bad")}>
      <p className="min-w-0 flex-1 py-0.5 break-words">{kept.current}</p>
      <button type="button" aria-label="Dismiss" onClick={onClose} className="tap grid size-6 shrink-0 place-items-center rounded-chip"><X className="size-4" aria-hidden="true" /></button>
    </div>
  );
}