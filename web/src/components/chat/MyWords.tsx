// What he said, as he said it. A page he pasted is set as a page, and a very long text is folded: he knows what is in it.
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Markdown } from "@/lib/markdown";
import { isLong, isPage } from "@/lib/format";
import { cn } from "@/lib/utils";

export function MyWords({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const long = isLong(text);
  return (
    <div data-mine data-opens className="mine min-w-0 rounded-2xl rounded-br-chip bg-track px-4 py-2.5 text-[15px] leading-6 break-words">
      <div className={cn(long && !all && "folded")}>{isPage(text) ? <Markdown text={text} plain /> : <p className="whitespace-pre-wrap">{text}</p>}</div>
      {long && (
        <button type="button" data-more aria-expanded={all} onClick={() => setAll(!all)} className="mt-1 -ml-1 flex h-7 items-center gap-1 rounded-chip px-1 text-meta text-ink-2 hover:text-ink pointer-coarse:h-11">
          {all ? "Show less" : "Read more"}
          <ChevronDown className={cn("size-3.5 text-icon", all && "rotate-180")} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
