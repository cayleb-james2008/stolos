// The card every piece sits in, and its title.
import type { ReactNode } from "react";

export function Figure({ title, label, children }: { title?: ReactNode; label: string; children: ReactNode }) {
  return (
    <figure className="piece card min-w-0 p-4" aria-label={label}>
      {title && <figcaption className="mb-3 text-sm font-medium text-balance">{title}</figcaption>}
      <div className="@container min-w-0">{children}</div>
    </figure>
  );
}

export function useSend(send: ((text: string) => void) | null) {
  // A double click must not say it twice before the screen hears that the engine is busy.
  return (text: string) => {
    const now = Date.now();
    if (!send || now - last < 800) return;
    last = now;
    send(text);
  };
}
let last = 0;
