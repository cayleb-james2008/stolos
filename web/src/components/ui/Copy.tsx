// One press puts words on the clipboard, and the button says that it did.
import { useEffect, useState } from "react";
import { Check, Copy as CopyIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function Copy({ text, label = "Copy", className }: { text: () => string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const over = window.setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(over);
  }, [done]);
  const Icon = done ? Check : CopyIcon;
  return (
    <button
      type="button"
      aria-label={done ? "Copied" : label}
      title={done ? "Copied" : label}
      onClick={() => void navigator.clipboard.writeText(text()).then(() => setDone(true), () => {})}
      className={cn("grid size-7 shrink-0 place-items-center rounded-control text-icon transition-colors duration-(--press) hover:bg-track hover:text-ink pointer-coarse:size-11", className)}
    >
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  );
}
