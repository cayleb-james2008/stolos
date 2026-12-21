"use client";
// Agentic thread: assistant-ui runtime + Thread/Message primitives, AI Elements Reasoning & Tool parts,
// Cult UI Expandable (via ProofBand), and Fleet's Markdown. Messages come from the Fleet transcript store.
import { useMemo } from "react";
import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { Button } from "@/components/ui/button";
import type { Transcript } from "@/lib/reduce";
import type { FleetEvent } from "@/lib/types";
import { CrownMark } from "@/components/Marks";
import { FleetCtx, MESSAGE_COMPONENTS, PartText, PartReasoning, PartTool, PartNotice, PartPlan, PartSteer } from "./FleetParts";
import { buildMessages } from "./fleetMessages";
import type { ProofRenderer } from "./TurnProof";
import { ReplayEventCard } from "./ReplayEventCard";

const SUGGESTIONS = [
  "Read this repo and tell me what it is and how it is structured",
  "Find the weakest part of this codebase and propose a small improvement",
  "Add the smallest test that proves the main path works, then run it",
];

function EmptyChannel({ onSuggestion }: { onSuggestion: (text: string) => void }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <div className="mb-3"><CrownMark size={22} /></div>
      <h2 className="text-[18px] font-medium text-ink">No messages yet</h2>
      <p className="mt-2 max-w-[46ch] text-sm leading-5 text-ink-2">Send a goal below. Fleet reads the project, asks before editing, and leaves a proof with the run.</p>
      <div className="mt-6 flex w-full max-w-[520px] flex-col gap-2">
        {SUGGESTIONS.map((s) => (
          <Button
            key={s}
            variant="outline"
            onClick={() => onSuggestion(s)}
            className="h-auto w-full justify-start whitespace-normal rounded-lg border-hairline bg-surface px-4 py-3 text-left text-sm font-normal leading-5 text-ink-2"
          >
            {s}
          </Button>
        ))}
      </div>
    </div>
  );
}

export type FleetThreadProps = {
  transcript: Transcript;
  onSendText: (text: string) => Promise<boolean | void>;
  onStop?: () => Promise<void> | void;
  onSuggestion: (text: string) => void;
  renderProof: ProofRenderer;
  sessionId?: string;
  hasEarlier?: boolean;
  loadingEarlier?: boolean;
  onLoadEarlier?: () => void;
  onReplayEvent?: (seq: number) => void;
  replayFocus?: FleetEvent | null;
  onCloseReplayEvent?: () => void;
};

export function FleetThread({ transcript, onSendText, onStop, onSuggestion, renderProof, sessionId, hasEarlier, loadingEarlier, onLoadEarlier, onReplayEvent, replayFocus, onCloseReplayEvent }: FleetThreadProps) {
  const messages = useMemo(
    () => buildMessages(transcript),
    // rebuild whenever items or any tool payload/status changes
    [transcript.items, transcript.tools, transcript.toolOrder],
  );

  const waiting = useMemo(() => {
    const set = new Set<string>();
    for (const p of transcript.permissions) if (p.toolCallId) set.add(p.toolCallId);
    return set;
  }, [transcript.permissions]);

  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    isRunning: transcript.running,
    convertMessage: (m) => m,
    onNew: async (message) => {
      const text = message.content
        .filter((p): p is { type: "text"; text: string } => (p as { type?: string }).type === "text")
        .map((p) => ("text" in p ? p.text || "" : ""))
        .join("");
      await onSendText(text);
    },
    onCancel: async () => {
      await onStop?.();
    },
  });

  const ctxValue = useMemo(
    () => ({ tools: transcript.tools, toolEventSeq: transcript.toolEventSeq, waiting, renderProof, sessionId, onReplayEvent, onStop }),
    [transcript.tools, transcript.toolEventSeq, waiting, renderProof, sessionId, onReplayEvent, onStop],
  );

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <FleetCtx.Provider value={ctxValue}>
        <ThreadPrimitive.Root className="flex min-h-0 flex-1 flex-col">
          <ThreadPrimitive.Viewport className="relative min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-[840px] flex-col gap-4 px-4 py-4 sm:px-6">
              {hasEarlier ? (
                <div className="flex justify-center pb-1">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={loadingEarlier}
                    onClick={onLoadEarlier}
                    className="h-auto rounded-md border-hairline bg-surface px-3 py-1 text-xs font-normal leading-5 text-ink-2 hover:bg-track hover:text-ink"
                  >
                    {loadingEarlier ? "Loading earlier…" : "Load earlier history"}
                  </Button>
                </div>
              ) : null}
              {replayFocus ? <ReplayEventCard event={replayFocus} onClose={onCloseReplayEvent} /> : null}
              <ThreadPrimitive.Empty>
                <EmptyChannel onSuggestion={onSuggestion} />
              </ThreadPrimitive.Empty>
              <ThreadPrimitive.Messages components={MESSAGE_COMPONENTS} />
            </div>
          </ThreadPrimitive.Viewport>
        </ThreadPrimitive.Root>
      </FleetCtx.Provider>
    </AssistantRuntimeProvider>
  );
}

export { PartText, PartReasoning, PartTool, PartNotice, PartPlan, PartSteer };
