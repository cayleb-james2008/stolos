// What opens under a line. It is made only when it is open, and keeps its last look on the way out.
import { useRef, type ReactNode } from "react";
import { usePresence } from "@/lib/motion";

export function Fold({ open, children }: { open: boolean; children: () => ReactNode }) {
  const how = usePresence(open);
  const kept = useRef<ReactNode>(null);
  if (open) kept.current = children();
  return how ? <div className="fold" data-how={how}>{kept.current}</div> : null;
}