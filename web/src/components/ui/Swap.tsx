// One short line whose words change while he watches. New words rise into the place of the old ones, and none is gone
// before it could be read.
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const READ = 320;

export function Swap({ text, className }: { text: string; className?: string }) {
  const [shown, setShown] = useState(text);
  const since = useRef(performance.now());
  useEffect(() => {
    if (text === shown) return;
    const timer = setTimeout(() => {
      since.current = performance.now();
      setShown(text);
    }, Math.max(0, READ - (performance.now() - since.current)));
    return () => clearTimeout(timer);
  }, [text, shown]);
  return <span key={shown} className={cn("swap block truncate", className)}>{shown}</span>;
}