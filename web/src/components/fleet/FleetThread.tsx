"use client";
// Agentic thread: assistant-ui runtime + Thread/Message primitives, AI Elements Reasoning & Tool parts,
// Cult UI Expandable (via ProofBand), and Fleet's Markdown. Messages come from the Fleet transcript store.
import { createContext, useContext, useMemo, type ComponentType, type ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { Brain, CheckCircle2, Circle, CircleDot, FileText, FolderInput, Globe, PencilLine, Search, Terminal, Trash2, Wrench, AlertTriangle, Info, AlertCircle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "@/components/ai-elements/reasoning";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "@/components/ai-elements/tool";
import { Markdown } from "@/lib/markdown";
import { toolKindLabel, type MessageItem, type Transcript } from "@/lib/reduce";
import type { GateResult, ToolState } from "@/lib/types";
import { toolOutputText, toolSubtitle } from "@/lib/tools";
import { cn } from "@/lib/utils";
import { CrownMark } from "@/ide/Marks";
import { TurnProof } from "./TurnProof";
import { DiffView } from "./DiffView";

type FleetCtxValue = { tools: Record<string, ToolState>; waiting: Set<string> };
const FleetCtx = createContext<FleetCtxValue>({ tools: {}, waiting: new Set() });

const KIND_ICON: Record<string, ComponentType<{ className?: string }>> = {
  read: FileText,
  edit: PencilLine,
  delete: Trash2,
  move: FolderInput,
  search: Search,
  execute: Terminal,
  think: Brain,
  fetch: Globe,
  switch_mode: Wrench,
};

function aiStateOf(tool: ToolState, waiting: boolean): string {
  if (waiting && (tool.status === "pending" || tool.status === "in_progress")) return "approval-requested";
  if (tool.status === "completed") return "output-available";
  if (tool.status === "failed") return "output-error";
  if (tool.status === "in_progress") return "input-available";
  return "input-streaming";
}

/* ---------- message part components (module-level so they never remount) ---------- */

function PartText({ text }: { text?: string }) {
  return <Markdown text={text || ""} />;
}

function PartReasoning({ text, status }: { text?: string; status?: { type?: string } }) {
  if (!text) return null;
  return (
    <Reasoning isStreaming={status?.type === "running"} defaultOpen={false}>
      <ReasoningTrigger />
      <ReasoningContent>{text}</ReasoningContent>
    </Reasoning>
  );
}

function PartTool(props: { toolCallId?: string; toolName?: string }) {
  const { tools, waiting } = useContext(FleetCtx);
  const id = props.toolCallId || "";
  const tool = tools[id];
  if (!tool) return null;
  const Icon = KIND_ICON[tool.kind || "other"] || Wrench;
  const state = aiStateOf(tool, waiting.has(id));
  const output = toolOutputText(tool);
  const failed = tool.status === "failed";
  return (
    <div className="space-y-0">
      <Tool className="mb-1 border border-hairline bg-surface">
        <ToolHeader
          type={("tool-" + (tool.name || "tool")) as never}
          state={state as never}
          title={(tool.title || tool.name || "Tool") + (tool.kind ? " · " + toolKindLabel(tool.kind) : "")}
          subtitle={toolSubtitle(tool) || tool.name || ""}
          icon={<Icon className="size-4" />}
        />
        {tool.diff ? (
          <div className="px-3 pb-2.5">
            <DiffView key={tool.toolCallId} diff={tool.diff} maxLines={12} />
          </div>
        ) : null}
        <ToolContent>
          <div className="grid gap-0 sm:grid-cols-2">
            <ToolInput input={tool.rawInput} className="px-3 py-2.5" />
            <ToolOutput
              output={failed ? undefined : output || undefined}
              errorText={failed ? output || "The tool failed." : undefined}
              className="border-t border-hairline px-3 py-2.5 sm:border-l sm:border-t-0"
            />
          </div>
        </ToolContent>
      </Tool>
      {tool.rawInput === undefined ? null : (
        <span className="sr-only">Tool {tool.name || "step"} state {state}</span>
      )}
    </div>
  );
}

function PartNotice({ data }: { data?: { text?: string; tone?: string } }) {
  const tone = data?.tone || "info";
  const Icon = tone === "error" ? AlertCircle : tone === "warn" ? AlertTriangle : Info;
  return (
    <div className="flex items-start gap-2 px-1 text-xs leading-5 text-ink-2">
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone === "error" ? "text-destructive-foreground" : tone === "warn" ? "text-warning-foreground" : "text-ink-3")} aria-hidden="true" />
      <span className="min-w-0 flex-1">{data?.text || ""}</span>
    </div>
  );
}

function PartPlan({ data }: { data?: { entries?: Array<{ content?: string; status?: string; priority?: string }> } }) {
  const entries = data?.entries || [];
  if (!entries.length) return null;
  return (
    <div className="rounded-lg border border-hairline bg-surface px-3 py-2.5" data-testid="plan-card">
      <h3 className="text-sm font-medium text-ink">Plan</h3>
      <ol className="mt-1.5 space-y-1.5">
        {entries.map((e, i) => {
          const status = e.status || "pending";
          const done = status === "completed";
          const active = status === "in_progress";
          return (
            <li
              key={i}
              data-plan-status={status}
              title={e.priority ? "Priority: " + e.priority : undefined}
              className="flex items-start gap-2 text-sm leading-5"
            >
              {done ? (
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success-foreground" aria-label="Completed" />
              ) : active ? (
                <CircleDot className="mt-0.5 size-3.5 shrink-0 text-blue" aria-label="In progress" />
              ) : (
                <Circle className="mt-0.5 size-3.5 shrink-0 text-icon" aria-label="Pending" />
              )}
              <span className={cn("min-w-0 flex-1", done ? "text-ink-3" : active ? "font-medium text-ink" : "text-ink-2")}>
                {e.content || "step"}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function PartUserImages({ data }: { data?: { images?: Array<{ mimeType: string; data: string; name?: string }> } }) {
  const images = data?.images || [];
  if (!images.length) return null;
  return (
    <div className="flex w-full flex-wrap justify-end gap-1.5">
      {images.map((img, i) => (
        <img
          key={i}
          src={"data:" + img.mimeType + ";base64," + img.data}
          alt={img.name || "Attached image " + (i + 1)}
          loading="lazy"
          className="max-h-40 max-w-[240px] rounded-lg border border-hairline bg-surface object-cover"
        />
      ))}
    </div>
  );
}

function PartSteer() {
  return (
    <div className="flex w-full justify-end">
      <span className="rounded-md border border-hairline bg-surface px-2 py-0.5 text-xs text-ink-2">Steer</span>
    </div>
  );
}

function PartProof({ data }: { data?: { gate?: GateResult; id?: string } }) {
  if (!data?.gate) return null;
  return <TurnProof gate={data.gate} id={data.id || String(data.gate.at)} />;
}

function UserText({ text }: { text?: string }) {
  return (
    <div className="flex w-full justify-end">
      <div className="bubble-user max-w-[88%] whitespace-pre-wrap break-words">{text}</div>
    </div>
  );
}

const USER_PARTS = {
  Text: UserText as unknown as ComponentType<any>,
  data: {
    by_name: {
      steer: PartSteer as unknown as ComponentType<any>,
      "user-images": PartUserImages as unknown as ComponentType<any>,
    },
  },
};

const ASSISTANT_PARTS = {
  Text: PartText as unknown as ComponentType<any>,
  Reasoning: PartReasoning as unknown as ComponentType<any>,
  tools: { Fallback: PartTool as unknown as ComponentType<any> },
  data: {
    by_name: {
      notice: PartNotice as unknown as ComponentType<any>,
      plan: PartPlan as unknown as ComponentType<any>,
      proof: PartProof as unknown as ComponentType<any>,
    },
  },
};

function UserMessage() {
  return (
    <MessagePrimitive.Root className="flex flex-col items-end gap-1.5">
      <span className="pr-1 text-xs text-ink-3">You</span>
      <MessagePrimitive.Parts components={USER_PARTS} />
    </MessagePrimitive.Root>
  );
}

function AssistantMessage() {
  return (
    <MessagePrimitive.Root className="flex gap-3">
      <div className="mt-0.5 flex w-5 shrink-0 justify-center pt-0.5"><CrownMark size={14} /></div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-2 text-xs text-ink-3">
          <span className="font-medium text-ink-2">Fleet</span>
        </div>
        <div className="min-w-0">
          <MessagePrimitive.Parts components={ASSISTANT_PARTS} />
        </div>
      </div>
    </MessagePrimitive.Root>
  );
}

const MESSAGE_COMPONENTS = { UserMessage, AssistantMessage };

/* ---------- transcript -> ThreadMessageLike[] ---------- */

function buildMessages(transcript: Transcript): ThreadMessageLike[] {
  const out: ThreadMessageLike[] = [];
  let assistant: { id: string; parts: any[]; at: number } | null = null;
  let lastAt = Date.now();

  const ensureAssistant = (seedId: string, at: number) => {
    if (!assistant) {
      assistant = { id: "a:" + seedId, parts: [], at };
      out.push({ role: "assistant", id: assistant.id, content: assistant.parts as never, createdAt: new Date(at) });
    }
    return assistant;
  };

  for (const it of transcript.items) {
    if ("at" in it && typeof (it as { at?: number }).at === "number") lastAt = (it as { at: number }).at;
    if (it.kind === "message") {
      const item = it as MessageItem;
      if (item.role === "user" || item.role === "steer") {
        assistant = null;
        const parts: any[] = [];
        if (item.role === "steer") parts.push({ type: "data-steer", data: {} });
        if (item.images?.length) parts.push({ type: "data-user-images", data: { images: item.images } });
        if (item.text) parts.push({ type: "text", text: item.text });
        out.push({ role: "user", id: item.id, content: parts as never, createdAt: new Date(item.at) });
      } else if (item.role === "agent") {
        const a = ensureAssistant(item.id, item.at);
        a.parts.push({ type: "text", text: item.text });
      } else if (item.role === "thought") {
        const a = ensureAssistant(item.id, item.at);
        a.parts.push({ type: "reasoning", text: item.text });
      }
    } else if (it.kind === "tool") {
      const id = it.id.replace(/^t:/, "");
      const tool = transcript.tools[id];
      if (!tool) continue;
      const a = ensureAssistant(it.id, lastAt);
      const raw = tool.rawInput;
      const args = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
      a.parts.push({
        type: "tool-call",
        toolCallId: tool.toolCallId,
        toolName: tool.name || tool.kind || "tool",
        args,
        argsText: JSON.stringify(raw ?? {}),
      });
    } else if (it.kind === "notice") {
      const a = ensureAssistant(it.id, lastAt);
      a.parts.push({ type: "data-notice", data: { text: it.text, tone: it.tone } });
    } else if (it.kind === "plan") {
      const a = ensureAssistant(it.id, lastAt);
      a.parts.push({ type: "data-plan", data: { entries: it.entries } });
    } else if (it.kind === "proof") {
      const a = ensureAssistant(it.id, it.at);
      a.parts.push({ type: "data-proof", data: { gate: it.gate, id: it.id } });
    }
  }
  return out;
}

const SUGGESTIONS = [
  "Read this repo and tell me what it is and how it is structured.",
  "Find the weakest part of this codebase and propose a small improvement.",
  "Add the smallest test that proves the main path works, then run it.",
];

function EmptyChannel({ onSuggestion }: { onSuggestion: (text: string) => void }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <div className="mb-3"><CrownMark size={22} /></div>
      <h2 className="text-[18px] font-semibold tracking-[-0.01em] text-ink">No messages yet</h2>
      <p className="mt-1.5 max-w-[46ch] text-sm leading-5 text-ink-2">Send a goal below. Fleet reads the project, asks before editing, and leaves a proof with the run.</p>
      <div className="mt-5 flex w-full max-w-[520px] flex-col gap-2">
        {SUGGESTIONS.map((s) => (
          <Button
            key={s}
            variant="outline"
            onClick={() => onSuggestion(s)}
            className="h-auto w-full justify-start whitespace-normal rounded-lg border-hairline bg-surface px-3 py-2 text-left text-sm font-normal leading-5 text-ink-2"
          >
            <Sparkles className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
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
};

export function FleetThread({ transcript, onSendText, onStop, onSuggestion }: FleetThreadProps) {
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

  const ctxValue = useMemo(() => ({ tools: transcript.tools, waiting }), [transcript.tools, waiting]);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <FleetCtx.Provider value={ctxValue}>
        <ThreadPrimitive.Root className="flex min-h-0 flex-1 flex-col">
          <ThreadPrimitive.Viewport className="relative min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-[840px] flex-col gap-4 px-4 py-4 sm:px-6">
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
