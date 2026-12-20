"use client";
// AI Elements Task (adapted to Fleet flat tokens).
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { ChevronDownIcon, ListChecksIcon } from "lucide-react";
import type { ComponentProps } from "react";

export type TaskItemFileProps = ComponentProps<"div">;
export const TaskItemFile = ({ children, className, ...props }: TaskItemFileProps) => (
  <div className={cn("inline-flex items-center gap-1 rounded-md border border-hairline bg-track px-1.5 py-0.5 text-xs text-ink", className)} {...props}>
    {children}
  </div>
);

export type TaskItemProps = ComponentProps<"div">;
export const TaskItem = ({ children, className, ...props }: TaskItemProps) => (
  <div className={cn("text-sm text-ink-2", className)} {...props}>
    {children}
  </div>
);

export type TaskProps = ComponentProps<typeof Collapsible>;
export const Task = ({ defaultOpen = true, className, ...props }: TaskProps) => (
  <Collapsible className={cn(className)} defaultOpen={defaultOpen} {...props} />
);

export type TaskTriggerProps = ComponentProps<typeof CollapsibleTrigger> & { title: string; meta?: string };
export const TaskTrigger = ({ children, className, title, meta, ...props }: TaskTriggerProps) => (
  <CollapsibleTrigger
    className={cn(
      "group flex w-full cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-left text-sm text-ink-2 outline-none transition-colors duration-(--dur-reveal) hover:bg-track/60 hover:text-ink active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-surface",
      className,
    )}
    {...props}
  >
    {children ?? (
      <>
        <ListChecksIcon className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
        <span className="font-medium text-ink">{title}</span>
        {meta ? <span className="ml-auto font-mono text-xs tabular-nums text-ink-3">{meta}</span> : null}
        <ChevronDownIcon className={cn("size-4 shrink-0 text-ink-3 transition-transform group-data-[state=open]:rotate-180", !meta && "ml-auto")} aria-hidden="true" />
      </>
    )}
  </CollapsibleTrigger>
);

export type TaskContentProps = ComponentProps<typeof CollapsibleContent>;
export const TaskContent = ({ children, className, ...props }: TaskContentProps) => (
  <CollapsibleContent className={cn("text-ink-2", className)} {...props}>
    <div className="mt-2 space-y-2 border-l border-hairline pl-3">{children}</div>
  </CollapsibleContent>
);
