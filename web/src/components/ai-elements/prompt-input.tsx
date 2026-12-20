"use client";
// AI Elements PromptInput (adapted to Fleet's text path: same part names, flat bordered composer, no file uploads yet).
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ArrowUpIcon, Loader2Icon } from "lucide-react";
import {
  createContext,
  useContext,
  type ComponentProps,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export type PromptInputStatus = "ready" | "submitted" | "streaming" | "error";
const PromptInputContext = createContext<{ status: PromptInputStatus }>({ status: "ready" });

export type PromptInputProps = Omit<ComponentProps<"form">, "children"> & {
  status?: PromptInputStatus;
  children?: ReactNode;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
};

export const PromptInput = ({ className, status = "ready", children, onSubmit, ...props }: PromptInputProps) => (
  <PromptInputContext.Provider value={{ status }}>
    <form
      className={cn(
        "w-full rounded-xl border border-hairline bg-surface p-2 transition-colors duration-(--dur-reveal) focus-within:border-blue focus-within:ring-2 focus-within:ring-blue-soft",
        className,
      )}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.(e);
      }}
      {...props}
    >
      {children}
    </form>
  </PromptInputContext.Provider>
);

export const PromptInputBody = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("flex items-start gap-2 px-1 pt-1", className)} {...props} />
);

export type PromptInputTextareaProps = ComponentProps<"textarea">;

export const PromptInputTextarea = ({ className, onKeyDown, ...props }: PromptInputTextareaProps) => (
  <textarea
    className={cn(
      "block max-h-[220px] min-h-12 w-full resize-none bg-transparent px-2 py-2 text-sm leading-5 text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue",
      className,
    )}
    onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
      onKeyDown?.(e);
    }}
    {...props}
  />
);

export const PromptInputFooter = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("flex items-center justify-between gap-2 px-1 pb-0 pt-1", className)} {...props} />
);

export const PromptInputTools = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("flex min-w-0 items-center gap-2", className)} {...props} />
);

export const PromptInputButton = ({ className, ...props }: ComponentProps<typeof Button>) => (
  <Button variant="ghost" size="sm" className={cn("h-8 gap-2 px-2 text-xs text-ink-2", className)} {...props} />
);

export type PromptInputSubmitProps = ComponentProps<typeof Button> & {
  status?: PromptInputStatus;
};

export const PromptInputSubmit = ({ className, status = "ready", children, disabled, ...props }: PromptInputSubmitProps) => {
  const ctx = useContext(PromptInputContext);
  const st = status === "ready" ? ctx.status : status;
  return (
    <Button type="submit" disabled={disabled} className={cn("h-8 gap-1.5 rounded-md px-3 text-sm font-medium", className)} {...props}>
      {st === "submitted" ? <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ArrowUpIcon className="size-4" aria-hidden="true" />}
      {children ?? "Send"}
    </Button>
  );
};
