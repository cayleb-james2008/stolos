// Rows that change places slide there, so he sees which one went where. What he moved to by hand stands at once.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { glide } from "@/lib/motion";

/** `order` names the rows from top to bottom; each child of the list carries its name as `data-id`. */
export function useReorder(list: RefObject<HTMLElement | null>, order: string[]): void {
  const was = useRef<Map<string, number> | null>(null);
  useLayoutEffect(() => {
    const now = new Map<string, number>();
    for (const row of list.current?.querySelectorAll<HTMLElement>(":scope > [data-id]") ?? []) {
      now.set(row.dataset.id!, row.offsetTop);
      const before = was.current?.get(row.dataset.id!);
      if (before !== undefined && before !== row.offsetTop) glide(row, { y: before - row.offsetTop });
    }
    was.current = now;
  }, [order.join()]);
}