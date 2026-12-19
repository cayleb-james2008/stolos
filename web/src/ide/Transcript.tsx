import type { ComponentType } from "react";
import { AlertCircle, AlertTriangle, Brain, ChevronDown, FileText, FolderInput, Globe, Info, PencilLine, Search, Terminal, Trash2, Wrench } from "lucide-react";
import { Expandable, ExpandableContent, ExpandableTrigger } from "@/components/ui/expandable";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { Pill } from "@/components/kibo-ui/pill";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Markdown } from "@/lib/markdown";
import { fmtClock } from "@/lib/format";
import { toolCommandOf, toolInputText, toolOutputText, toolPathOf } from "@/lib/tools";
import type { DiffPreview, ToolState } from "@/lib/types";
import type { MessageItem, NoticeItem, Transcript as TranscriptState, TranscriptItem } from "@/lib/reduce";
import { CrownMark } from "./Marks";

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

function StatusPill({ tool, waiting }: { tool: ToolState; waiting: boolean }) {
  const base = "min-h-6 shrink-0 px-2.5 py-0.5 text-xs";
  if (waiting && (tool.status === "pending" || tool.status === "in_progress")) {
    return <Pill variant="warning" className={base}>Needs you</Pill>;
  }
  if (tool.status === "completed") return <Pill variant="success" className={base}>Done</Pill>;
  if (tool.status === "failed") return <Pill variant="error" className={base}>Failed</Pill>;
  if (tool.status === "in_progress") return <Pill variant="info" className={base}>Running</Pill>;
  return <Pill variant="secondary" className={base}>Queued</Pill>;
}

export function DiffView({ diff }: { diff: DiffPreview }) {
  const shown = diff.lines.slice(0, 24);
  const hidden = diff.lines.length - shown.length;
  return (
    <div className="overflow-hidden rounded-lg border border-hairline">
      <div className="flex items-center gap-2 border-b border-hairline bg-board px-2.5 py-1.5 font-mono text-xs leading-5">
        <span className="min-w-0 flex-1 truncate text-ink-2">{diff.path || "file"}</span>
        <span className="text-success-foreground">+{diff.additions}</span>
        <span className="text-destructive-foreground">-{diff.deletions}</span>
      </div>
      <div className="max-h-72 overflow-auto py-0.5 font-mono text-xs leading-5 text-ink">
        {shown.map((l, i) => (
          <div
            key={i}
            className={cn(
              "grid grid-cols-[20px_minmax(0,1fr)]",
              l.t === "add" && "bg-dot-green/10",
              l.t === "del" && "bg-unread/10",
            )}
          >
            <span className="select-none text-center text-ink-3" aria-hidden="true">
              {l.t === "add" ? "+" : l.t === "del" ? "-" : l.t === "hunk" ? "…" : " "}
            </span>
            <span className="whitespace-pre-wrap break-words pr-2">{l.text || " "}</span>
          </div>
        ))}
      </div>
      {hidden > 0 ? (
        <div className="border-t border-hairline px-2.5 py-1.5 text-xs text-ink-3">{hidden} more lines, trimmed in this view</div>
      ) : null}
    </div>
  );
}

function ToolCard({ tool, waiting }: { tool: ToolState; waiting: boolean }) {
  const Icon = KIND_ICON[tool.kind || "other"] || Wrench;
  const cmd = toolCommandOf(tool.rawInput);
  const path = toolPathOf(tool.rawInput);
  const subtitle = cmd ? "$ " + cmd : path;
  const input = toolInputText(tool);
  const output = toolOutputText(tool);
  const failed = tool.status === "failed";

  return (
    <div className={cn("overflow-hidden rounded-xl border bg-surface", waiting ? "border-warning-foreground" : "border-hairline")}>
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border border-hairline bg-board text-icon">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-medium text-ink">{tool.title || tool.name || "Tool"}</span>
            <span className="font-mono text-xs text-ink-3">{tool.name}</span>
          </div>
          {subtitle ? <div className="mt-0.5 break-words font-mono text-xs leading-5 text-ink-2">{subtitle}</div> : null}
        </div>
        <StatusPill tool={tool} waiting={waiting} />
      </div>

      {tool.diff ? (
        <div className="border-t border-hairline p-2">
          <DiffView diff={tool.diff} />
        </div>
      ) : null}

      {failed && output ? (
        <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words border-t border-hairline bg-board px-3 py-2.5 font-mono text-xs leading-5 text-ink-2">
          {output.slice(0, 1200)}
        </pre>
      ) : null}

      <div className="border-t border-hairline px-1.5 py-1">
        <Expandable expandDirection="vertical" expandBehavior="push" className="w-full">
          {({ isExpanded }) => (
            <>
              <ExpandableTrigger
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs font-medium text-ink-2 outline-none transition-colors duration-(--dur-reveal) hover:bg-board hover:text-ink active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-blue focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <span>Raw input and output</span>
                <ChevronDown
                  className={cn("size-3.5 shrink-0 text-icon transition-transform motion-reduce:transition-none", isExpanded && "rotate-180")}
                  aria-hidden="true"
                />
              </ExpandableTrigger>
              <ExpandableContent preset="fade" className="px-2 pb-2 pt-1.5">
                <div className="space-y-2">
                  {input ? (
                    <div>
                      <div className="pb-1 text-xs font-medium text-ink-3">Input</div>
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-hairline bg-board p-2.5 font-mono text-xs leading-5 text-ink-2">
                        {input.slice(0, 2400)}
                      </pre>
                    </div>
                  ) : null}
                  {output ? (
                    <div>
                      <div className="pb-1 text-xs font-medium text-ink-3">Output</div>
                      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-hairline bg-board p-2.5 font-mono text-xs leading-5 text-ink-2">
                        {output.slice(0, 3200)}
                      </pre>
                    </div>
                  ) : null}
                  {!input && !output ? <p className="text-xs text-ink-3">No payload was captured for this step.</p> : null}
                </div>
              </ExpandableContent>
            </>
          )}
        </Expandable>
      </div>
    </div>
  );
}

function UserMessage({ item }: { item: MessageItem }) {
  const steer = item.role === "steer";
  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-2 px-1 text-xs text-ink-3">
        <span className="font-medium text-ink-2">{steer ? "Steer" : "You"}</span>
        <span className="font-mono">{fmtClock(item.at)}</span>
      </div>
      <div className="max-w-[92%] whitespace-pre-wrap break-words rounded-xl rounded-br-md bg-board px-3.5 py-2.5 text-sm leading-5 text-ink">
        {item.text}
      </div>
    </div>
  );
}

function AgentMessage({ item, streaming }: { item: MessageItem; streaming: boolean }) {
  return (
    <div className="flex gap-2.5">
      <CrownMark size={18} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-xs text-ink-3">
          <span className="font-medium text-ink-2">Fleet</span>
          <span className="font-mono">{fmtClock(item.at)}</span>
          {streaming ? (
            <TextShimmer as="span" className="text-xs">
              writing
            </TextShimmer>
          ) : null}
        </div>
        <div className="mt-1">
          <Markdown text={item.text} />
        </div>
      </div>
    </div>
  );
}

function ThoughtBlock({ item, live }: { item: MessageItem; live: boolean }) {
  return (
    <div className="rounded-xl border border-hairline bg-surface px-1.5 py-1">
      <Expandable expandDirection="vertical" expandBehavior="push" className="w-full">
        {({ isExpanded }) => (
          <>
            <ExpandableTrigger
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-ink-2 outline-none transition-colors duration-(--dur-reveal) hover:bg-board hover:text-ink active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-blue focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <span className="flex items-center gap-2">
                <Brain className="size-3.5 text-icon" aria-hidden="true" />
                Thinking
                <span className="font-mono font-normal text-ink-3">{item.text.length} characters</span>
                {live ? (
                  <TextShimmer as="span" className="text-xs">
                    in progress
                  </TextShimmer>
                ) : null}
              </span>
              <ChevronDown
                className={cn("size-3.5 shrink-0 text-icon transition-transform motion-reduce:transition-none", isExpanded && "rotate-180")}
                aria-hidden="true"
              />
            </ExpandableTrigger>
            <ExpandableContent preset="fade" className="px-2 pb-2 pt-1">
              <p className="whitespace-pre-wrap break-words text-sm leading-5 text-ink-2">{item.text}</p>
            </ExpandableContent>
          </>
        )}
      </Expandable>
    </div>
  );
}

function NoticeRow({ item }: { item: NoticeItem }) {
  const Icon = item.tone === "error" ? AlertCircle : item.tone === "warn" ? AlertTriangle : Info;
  const tone = item.tone === "error" ? "text-destructive-foreground" : item.tone === "warn" ? "text-warning-foreground" : "text-ink-3";
  return (
    <div className="flex items-start gap-2 px-1">
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone)} aria-hidden="true" />
      <p className="min-w-0 flex-1 text-xs leading-5 text-ink-2">{item.text}</p>
    </div>
  );
}

const SUGGESTIONS = [
  "Read this repo and tell me what it is and how it is structured.",
  "Find the weakest part of this codebase and propose a small improvement.",
  "Add the smallest test that proves the main path works, then run it.",
];

function EmptyChannel({ onSuggestion }: { onSuggestion: (text: string) => void }) {
  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-4 py-8 sm:px-8">
      <div className="rounded-2xl border border-hairline bg-surface p-5">
        <div className="flex items-center gap-2.5">
          <CrownMark size={22} />
          <h2 className="text-title font-medium leading-7 text-ink">The channel is open.</h2>
        </div>
        <p className="mt-2 max-w-[56ch] text-sm leading-5 text-ink-2">
          Give Fleet a goal. It reads first, argues the plan, asks before touching files, and leaves a proof with the run.
        </p>
        <div className="mt-4 flex flex-col gap-2">
          {SUGGESTIONS.map((s) => (
            <Button
              key={s}
              variant="outline"
              onClick={() => onSuggestion(s)}
              className="h-auto w-full justify-start whitespace-normal bg-surface px-3 py-2 text-left text-sm font-normal leading-5 text-ink-2"
            >
              {s}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

type Props = {
  transcript: TranscriptState;
  onSuggestion: (text: string) => void;
};

export function Transcript({ transcript, onSuggestion }: Props) {
  const { items, tools, running, permissions } = transcript;
  if (items.length === 0) return <EmptyChannel onSuggestion={onSuggestion} />;

  const lastItem = items[items.length - 1];
  const waiting = new Set(permissions.map((p) => p.toolCallId).filter(Boolean) as string[]);

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-5 px-4 py-5 sm:px-8">
      {items.map((it: TranscriptItem) => {
        if (it.kind === "message") {
          if (it.role === "user" || it.role === "steer") return <UserMessage key={it.id} item={it} />;
          if (it.role === "agent") {
            return <AgentMessage key={it.id} item={it} streaming={running && it.id === lastItem.id} />;
          }
          return <ThoughtBlock key={it.id} item={it} live={running && it.id === lastItem.id} />;
        }
        if (it.kind === "notice") return <NoticeRow key={it.id} item={it} />;
        if (it.kind === "tool") {
          const id = it.id.replace(/^t:/, "");
          const tool = tools[id];
          if (!tool) return null;
          return <ToolCard key={it.id} tool={tool} waiting={waiting.has(id)} />;
        }
        if (it.kind === "plan") {
          if (!it.entries.length) return null;
          return (
            <div key={it.id} className="rounded-xl border border-hairline bg-surface px-3 py-2.5">
              <h3 className="text-sm font-medium text-ink">Plan</h3>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-sm text-ink-2">
                {it.entries.map((e, i) => (
                  <li key={i}>{e.content || "step"}</li>
                ))}
              </ol>
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}
