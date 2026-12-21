"use client";
// Fleet transcript part components, shared context and assistant-ui message renderers.
import { createContext, useContext, type ComponentType } from "react";
import { MessagePrimitive } from "@assistant-ui/react";
import { Brain, CheckCircle2, Circle, CircleDot, FileText, FolderInput, Globe, PencilLine, Search, Terminal, Trash2, Wrench, AlertTriangle, Info, AlertCircle } from "lucide-react";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "@/components/ai-elements/reasoning";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "@/components/ai-elements/tool";
import { Markdown } from "@/lib/markdown";
import { toolKindLabel } from "@/lib/reduce";
import type { GateResult, ToolState } from "@/lib/types";
import { toolOutputText, toolSubtitle } from "@/lib/tools";
import { cn } from "@/lib/utils";
import { CrownMark } from "@/components/Marks";
import { TurnProof, type ProofRenderer } from "./TurnProof";
import { DiffView } from "./DiffView";

type FleetCtxValue = {
  tools: Record<string, ToolState>;
  toolEventSeq: Record<string, number>;
  waiting: Set<string>;
  renderProof: ProofRenderer;
  sessionId?: string;
  onReplayEvent?: (seq: number) => void;
};
const FleetCtx = createContext<FleetCtxValue | null>(null);

function useFleetCtx(): FleetCtxValue {
  const ctx = useContext(FleetCtx);
  if (!ctx) throw new Error("FleetCtx is missing: FleetThread must provide transcript tools and the proof renderer.");
  return ctx;
}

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
  const { tools, toolEventSeq, waiting } = useFleetCtx();
  const id = props.toolCallId || "";
  const tool = tools[id];
  if (!tool) return null;
  const Icon = KIND_ICON[tool.kind || "other"] || Wrench;
  const state = aiStateOf(tool, waiting.has(id));
  const output = toolOutputText(tool);
  const failed = tool.status === "failed";
  return (
    <div className="space-y-0" data-event-seq={toolEventSeq[id]}>
      <Tool className="mb-1">
        <ToolHeader
          type={("tool-" + (tool.name || "tool")) as never}
          state={state as never}
          title={tool.title || tool.name || "Tool"}
          kind={tool.kind ? toolKindLabel(tool.kind) : undefined}
          subtitle={toolSubtitle(tool) || tool.name || ""}
          icon={<Icon className="size-4" />}
        />
        {tool.diff ? (
          <div className="px-4 pb-3">
            <DiffView key={tool.toolCallId} diff={tool.diff} maxLines={12} />
          </div>
        ) : null}
        <ToolContent>
          <div className="grid gap-0 sm:grid-cols-2">
            <ToolInput input={tool.rawInput} className="px-4 py-3" />
            <ToolOutput
              output={failed ? undefined : output || undefined}
              errorText={failed ? output || "The tool failed." : undefined}
              className="border-t border-hairline px-4 py-3 sm:border-l sm:border-t-0"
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
    <div className="rounded-xl border border-hairline bg-surface px-4 py-3" data-testid="plan-card">
      <h3 className="text-sm font-medium text-ink">Plan</h3>
      <ol className="mt-2 space-y-2">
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
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success-foreground" aria-label="Completed" />
              ) : active ? (
                <CircleDot className="mt-0.5 size-4 shrink-0 text-blue" aria-label="In progress" />
              ) : (
                <Circle className="mt-0.5 size-4 shrink-0 text-icon" aria-label="Pending" />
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
          className="max-h-40 max-w-[240px] rounded-md border border-hairline bg-surface object-cover"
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

function PartProof({ data }: { data?: { gate?: GateResult; id?: string; turnId?: string | null } }) {
  const { renderProof, onReplayEvent, sessionId } = useFleetCtx();
  if (!data?.gate) return null;
  return (
    <TurnProof
      gate={data.gate}
      id={data.id || String(data.gate.at)}
      turnId={data.turnId || undefined}
      sessionId={sessionId}
      renderProof={renderProof}
      onReplayEvent={onReplayEvent}
    />
  );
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

export { FleetCtx, USER_PARTS, ASSISTANT_PARTS, MESSAGE_COMPONENTS, PartText, PartReasoning, PartTool, PartNotice, PartPlan, PartUserImages, PartSteer, PartProof };
