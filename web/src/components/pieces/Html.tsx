// A drawing of the agent's own, in a sealed frame: it gets the document by message and says how tall it is.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import { Figure } from "./Figure.tsx";

const theme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
const watchTheme = (notify: () => void) => {
  const look = new MutationObserver(notify);
  look.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => look.disconnect();
};

function Frame({ html, look }: { html: string; look: "light" | "dark" }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const posted = useRef(false);
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || e.data?.type !== "stolos:height" || !Number.isFinite(e.data.height)) return;
      setHeight(Math.min(900, Math.max(40, Math.ceil(e.data.height))));
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, []);

  return (
    <iframe
      ref={ref}
      src="/piece.html"
      title="Drawing by the agent"
      sandbox="allow-scripts allow-forms allow-pointer-lock"
      // Hidden until it is drawn, so an empty frame never flashes.
      className={cn("block w-full", height === null && "opacity-0")}
      style={{ height: height ?? 160 }}
      onLoad={() => {
        // Writing the document makes the frame load a second time.
        if (posted.current) return;
        posted.current = true;
        // The frame has no origin of its own, so only "*" reaches it.
        ref.current?.contentWindow?.postMessage({ type: "stolos:piece", html, theme: look }, "*");
      }}
    />
  );
}

export function Html({ html }: { html: string }) {
  const look = useSyncExternalStore(watchTheme, theme, () => "light" as const);
  // A frame takes one document, so another one (or another theme) gets a fresh frame.
  return (
    <Figure label="Drawing">
      <Frame key={look + html} html={html} look={look} />
    </Figure>
  );
}
