"use client";
// AI Elements Tool (adapted: Fleet Pill badges, pre blocks instead of the Shiki code block).
import { Pill } from "@/components/kibo-ui/pill";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import type { ToolUIPart } from "ai";
import { CheckCircleIcon, ChevronDownIcon, CircleIcon, ClockIcon, WrenchIcon, XCircleIcon } from "lucide-react";
import { isValidElement, useState, type ComponentProps, type ReactNode } from "react";

export type ToolProps = ComponentProps<typeof Collapsible>;

export const Tool = ({ className, ...props }: ToolProps) => (
  <Collapsible className={cn("not-prose w-full overflow-hidden rounded-xl border border-hairline bg-surface", className)} {...props} />
);

export type ToolHeaderProps = {
  title?: string;
  kind?: string;
  subtitle?: string;
  type: ToolUIPart["type"];
  state: ToolUIPart["state"];
  className?: string;
  icon?: ReactNode;
};

const getStatusBadge = (status: ToolUIPart["state"]) => {
  const state = status as string;
  const labels: Record<string, string> = {
    "input-streaming": "Pending",
    "input-available": "Running",
    "approval-requested": "Needs you",
    "approval-responded": "Answered",
    "output-available": "Done",
    "output-error": "Failed",
    "output-denied": "Denied",
  };
  const variants: Record<string, "secondary" | "info" | "warning" | "success" | "error"> = {
    "input-streaming": "secondary",
    "input-available": "info",
    "approval-requested": "warning",
    "approval-responded": "secondary",
    "output-available": "success",
    "output-error": "error",
    "output-denied": "error",
  };
  const icons: Record<string, ReactNode> = {
    "input-streaming": <CircleIcon className="size-3" aria-hidden="true" />,
    "input-available": <ClockIcon className="size-3" aria-hidden="true" />,
    "approval-requested": <ClockIcon className="size-3" aria-hidden="true" />,
    "approval-responded": <CheckCircleIcon className="size-3" aria-hidden="true" />,
    "output-available": <CheckCircleIcon className="size-3" aria-hidden="true" />,
    "output-error": <XCircleIcon className="size-3" aria-hidden="true" />,
    "output-denied": <XCircleIcon className="size-3" aria-hidden="true" />,
  };
  return (
    <Pill variant={variants[state] || "secondary"} className="min-h-6 shrink-0 gap-1.5 px-2.5 py-0.5 text-xs">
      {icons[state]}
      {labels[state] || state}
    </Pill>
  );
};

export const ToolHeader = ({ className, title, kind, subtitle, type, state, icon, ...props }: ToolHeaderProps) => (
  <CollapsibleTrigger
    className={cn(
      "group flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left outline-none transition-colors duration-(--dur-reveal) hover:bg-board active:scale-[0.997] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-surface",
      className,
    )}
    {...props}
  >
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-md border border-hairline bg-track text-icon">
        {icon ?? <WrenchIcon className="size-4" aria-hidden="true" />}
      </span>
      <div className="min-w-0">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-sm font-medium text-ink">{title ?? type.split("-").slice(1).join("-")}</span>
          {kind ? <span className="shrink-0 text-xs font-normal text-ink-3">{kind}</span> : null}
        </span>
        {subtitle !== undefined ? (
          subtitle ? <span className="block truncate font-mono text-xs text-ink-3">{subtitle}</span> : null
        ) : (
          <span className="block truncate font-mono text-xs text-ink-3">{type}</span>
        )}
      </div>
    </div>
    <div className="flex shrink-0 items-center gap-2">
      {getStatusBadge(state)}
      <ChevronDownIcon className="size-4 text-ink-3 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
    </div>
  </CollapsibleTrigger>
);

export type ToolContentProps = ComponentProps<typeof CollapsibleContent>;

export const ToolContent = ({ className, ...props }: ToolContentProps) => (
  <CollapsibleContent className={cn("border-t border-hairline text-ink-2", className)} {...props} />
);

export type ToolInputProps = ComponentProps<"div"> & { input: ToolUIPart["input"] };

const INPUT_LIMIT = 2400;

export const ToolInput = ({ className, input, ...props }: ToolInputProps) => {
  const [expanded, setExpanded] = useState(false);
  if (input === undefined || input === null) return null;
  const text = typeof input === "string" ? input : JSON.stringify(input, null, 2);
  const trimmed = text.length > INPUT_LIMIT;
  const shown = expanded || !trimmed ? text : text.slice(0, INPUT_LIMIT);
  return (
    <div className={cn("space-y-2 px-4 py-3", className)} {...props}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-medium text-ink-3">Parameters</h4>
        {trimmed ? (
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="h-6 px-2 text-xs text-ink-2"
          >
            {expanded ? "Show less" : "Show all"}
          </Button>
        ) : null}
      </div>
      <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all rounded-md border border-hairline bg-track p-3 font-mono text-xs leading-5 text-ink-2">
        {shown}
        {!expanded && trimmed ? "\n…" : ""}
      </pre>
    </div>
  );
};

export type ToolOutputProps = ComponentProps<"div"> & {
  output: ToolUIPart["output"];
  errorText?: string;
};

const OUTPUT_LIMIT = 3200;

export const ToolOutput = ({ className, output, errorText, ...props }: ToolOutputProps) => {
  const [expanded, setExpanded] = useState(false);
  if (!output && !errorText) return null;
  let text = "";
  if (errorText) text = errorText;
  else if (isValidElement(output)) text = String((output.props as { children?: unknown })?.children ?? "");
  else if (typeof output === "string") text = output;
  else if (typeof output === "object") {
    try {
      const o = output as Record<string, unknown>;
      text = typeof o.text === "string" ? o.text : JSON.stringify(output, null, 2);
    } catch {
      text = String(output);
    }
  } else text = String(output);
  const trimmed = text.length > OUTPUT_LIMIT;
  const shown = expanded || !trimmed ? text : text.slice(0, OUTPUT_LIMIT);
  return (
    <div className={cn("space-y-2 border-t border-hairline px-4 py-3", className)} {...props}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-medium text-ink-3">{errorText ? "Error" : "Result"}</h4>
        {trimmed ? (
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="h-6 px-2 text-xs text-ink-2"
          >
            {expanded ? "Show less" : "Show all"}
          </Button>
        ) : null}
      </div>
      <pre className={cn("max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md border border-hairline bg-track p-3 font-mono text-xs leading-5", errorText ? "text-destructive-foreground" : "text-ink-2")}>
        {shown}
        {!expanded && trimmed ? "\n…" : ""}
      </pre>
    </div>
  );
};
