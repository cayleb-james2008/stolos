import { useContext, useEffect, useRef, useState } from "react";
import { Maximize2, RotateCw, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogHead } from "@/components/ui/Dialog";
import { projectUrl } from "@/lib/project-url";
import { cn } from "@/lib/utils";
import { PieceContext } from "./context.ts";
import { Figure } from "./Figure.tsx";

const Frame = ({ src, title, narrow, height }: { src: string; title: string; narrow: boolean; height: string }) => (
  <div className="flex justify-center bg-board">
    <iframe src={src} title={title} sandbox="allow-scripts allow-forms allow-pointer-lock" loading="lazy" referrerPolicy="no-referrer" className={cn("block w-full", narrow && "max-w-[390px] border-x border-hairline")} style={{ height }} />
  </div>
);

export function Page({ path, title, height }: { path: string; title?: string; height: number }) {
  const { base, root } = useContext(PieceContext);
  const src = projectUrl(path, base, root);
  const name = title ?? path;
  const [near, setNear] = useState(false);
  const [round, setRound] = useState(0);
  const [narrow, setNarrow] = useState(false);
  const [large, setLarge] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "400px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [near, src]);

  const bar = (
    <>
      <Button variant="ghost" size="icon" aria-label="Reload" onClick={() => setRound(round + 1)}><RotateCw className="size-4" aria-hidden="true" /></Button>
      <Button variant="ghost" size="icon" aria-label="Phone width" aria-pressed={narrow} className={cn(narrow && "bg-track text-ink")} onClick={() => setNarrow(!narrow)}><Smartphone className="size-4" aria-hidden="true" /></Button>
    </>
  );

  return (
    <Figure label={name}>
      {!src ? (
        <p className="text-meta break-all text-ink-3">Page not available: {path}</p>
      ) : (
        <div ref={ref} className="-m-4 overflow-hidden rounded-[11px]">
          <div className="flex items-center gap-1 border-b border-hairline py-1 pr-1 pl-4">
            <figcaption className="min-w-0 flex-1 truncate text-sm font-medium">{name}</figcaption>
            {bar}
            <Button variant="ghost" size="icon" aria-label="Open large" onClick={() => setLarge(true)}><Maximize2 className="size-4" aria-hidden="true" /></Button>
          </div>
          {near ? <Frame key={round} src={src} title={name} narrow={narrow} height={height + "px"} /> : <div className="bg-board" style={{ height }} />}
          <Dialog open={large} onClose={() => setLarge(false)} label={name} width={1200}>
            <DialogHead title={name} onClose={() => setLarge(false)}>{bar}</DialogHead>
            <Frame key={round} src={src} title={name} narrow={narrow} height="min(680px, calc(100dvh - 88px))" />
          </Dialog>
        </div>
      )}
    </Figure>
  );
}
