"use client";
// AI Elements Confirmation (adapted: Fleet tokens, tolerant state checks).
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ToolUIPart } from "ai";
import { type ComponentProps, createContext, type ReactNode, useContext } from "react";

type ToolUIPartApproval =
  | { id: string; approved?: never; reason?: never }
  | { id: string; approved: boolean; reason?: string }
  | undefined;

type ConfirmationContextValue = { approval: ToolUIPartApproval; state: ToolUIPart["state"] };
const ConfirmationContext = createContext<ConfirmationContextValue | null>(null);

const useConfirmation = () => {
  const context = useContext(ConfirmationContext);
  if (!context) throw new Error("Confirmation components must be used within Confirmation");
  return context;
};

const s = (state: ToolUIPart["state"]) => state as string;

export type ConfirmationProps = ComponentProps<typeof Alert> & {
  approval?: ToolUIPartApproval;
  state: ToolUIPart["state"];
};

export const Confirmation = ({ className, approval, state, ...props }: ConfirmationProps) => {
  if (!approval || s(state) === "input-streaming" || s(state) === "input-available") return null;
  return (
    <ConfirmationContext.Provider value={{ approval, state }}>
      <Alert className={cn("flex flex-col gap-2", className)} {...props} />
    </ConfirmationContext.Provider>
  );
};

export const ConfirmationTitle = ({ className, ...props }: ComponentProps<typeof AlertDescription>) => (
  <AlertDescription className={cn("inline", className)} {...props} />
);

export const ConfirmationRequest = ({ children }: { children?: ReactNode }) => {
  const { state } = useConfirmation();
  if (s(state) !== "approval-requested") return null;
  return children;
};

export const ConfirmationAccepted = ({ children }: { children?: ReactNode }) => {
  const { approval, state } = useConfirmation();
  const st = s(state);
  if (!approval?.approved || (st !== "approval-responded" && st !== "output-denied" && st !== "output-available")) return null;
  return children;
};

export const ConfirmationRejected = ({ children }: { children?: ReactNode }) => {
  const { approval, state } = useConfirmation();
  const st = s(state);
  if (approval?.approved !== false || (st !== "approval-responded" && st !== "output-denied" && st !== "output-available")) return null;
  return children;
};

export const ConfirmationActions = ({ className, ...props }: ComponentProps<"div">) => {
  const { state } = useConfirmation();
  if (s(state) !== "approval-requested") return null;
  return <div className={cn("flex items-center justify-end gap-2 self-end", className)} {...props} />;
};

export const ConfirmationAction = (props: ComponentProps<typeof Button>) => (
  <Button className="h-8 px-3 text-sm" type="button" {...props} />
);
