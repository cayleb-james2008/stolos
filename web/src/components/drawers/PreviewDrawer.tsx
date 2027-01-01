// The Preview drawer: a page (PreviewPage.tsx), or what the agent drew and the pictures its tools sent.
import { useEffect, useMemo, useState } from "react";
import { Piece } from "@/components/pieces/Piece";
import { Button } from "@/components/ui/Button";
import { sessionUrl } from "@/lib/api";
import { previewOf, usePreviewClicks } from "@/lib/preview-ask";
import type { RunState } from "@/lib/run-state";
import { cn } from "@/lib/utils";
import { PreviewPage } from "./PreviewPage.tsx";

export { isSafePreviewUrl } from "./PreviewPage.tsx";

type Mode = "page" | "artifacts";
export type RunArtifact =
  | { id: string; kind: "ui" | "ui-html"; source: string }
  | { id: string; kind: "picture"; name: string };

const FENCE = /```(ui-html|ui)\s*\n([\s\S]*?)```/g;

export function extractArtifacts(run: RunState): RunArtifact[] {
  const out: RunArtifact[] = [];
  for (const item of run.items) {
    if (item.kind === "agent") {
      let match: RegExpExecArray | null;
      FENCE.lastIndex = 0;
      let idx = 0;
      while ((match = FENCE.exec(item.text)) !== null) {
        out.push({ id: `${item.id}-p-${idx++}`, kind: match[1] as "ui" | "ui-html", source: match[2]!.trim() });
      }
    } else if (item.kind === "work" && item.pictures?.length) {
      for (const name of item.pictures) out.push({ id: `${item.id}-img-${name}`, kind: "picture", name });
    }
  }
  return out;
}

export function PreviewDrawer({ sessionId, run, previewBase }: { sessionId: string; run: RunState; previewBase: string | null }) {
  const artifacts = useMemo(() => extractArtifacts(run), [run]);
  const [mode, setMode] = useState<Mode>(() => (artifacts.length > 0 && !previewBase && !previewOf(sessionId) ? "artifacts" : "page"));
  // An address clicked in the chat shows, whichever tab was open.
  const clicks = usePreviewClicks();
  useEffect(() => {
    if (previewOf(sessionId)) setMode("page");
  }, [clicks]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-hairline px-3 py-2">
        <div role="tablist" aria-label="Preview mode" className="grid grid-cols-2 rounded-control bg-track p-0.5">
          {([["page", "Local page"], ["artifacts", "Artifacts"]] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              onClick={() => setMode(id)}
              className={cn(
                "h-7 rounded-chip px-2.5 text-xs font-medium transition-colors duration-(--press) pointer-coarse:h-10",
                mode === id ? "bg-surface text-ink shadow-sheet" : "text-ink-2 hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === "page" ? (
        <PreviewPage sessionId={sessionId} previewBase={previewBase} />
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {artifacts.length === 0 ? (
            <p className="p-1 text-meta text-ink-2">No visual blocks or tool pictures in this run yet.</p>
          ) : (
            artifacts.map((art) => (
              <div key={art.id} className="space-y-2">
                {art.kind === "picture" ? (
                  <img
                    src={sessionUrl(sessionId, "pictures/" + encodeURIComponent(art.name))}
                    alt={"Run artifact " + art.name}
                    className="w-full rounded-control border border-hairline object-contain"
                  />
                ) : (
                  <Piece kind={art.kind} source={art.source} />
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
