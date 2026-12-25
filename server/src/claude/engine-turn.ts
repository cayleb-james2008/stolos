// Active turn lifecycle tracking and settlement for ClaudeEngine.
export type TurnMessage = {
  state: "sent" | "queued" | "taken" | "done";
  took?: (how: "absorbed" | "dropped") => void;
  lost?: () => void;
};

export type ClaudeTurn = {
  resolve: (value: { stopReason: string; usage: unknown }) => void;
  reject: (err: Error) => void;
  messages: Map<string, TurnMessage>;
  result: any;
  stopping: boolean;
  last?: NodeJS.Timeout;
};

/** How long a message may go unanswered once Claude rests. */
export const LAST_MS = 3000;
const STOPS: Record<string, string> = { max_tokens: "max_tokens", refusal: "refusal" };

/** Update the delivery state of one message sent to Claude Code. */
export function applyLifecycle(turn: ClaudeTurn | null, id: string, state: string): void {
  const message = turn?.messages.get(id);
  if (!message) return;
  if (state === "queued") message.state = "queued";
  else if (state === "started") {
    message.state = "taken";
    message.took?.("absorbed");
  } else {
    message.took?.(state === "completed" ? "absorbed" : "dropped");
    message.state = "done";
  }
}

/** Settle a finished Claude Code turn from its result payload and refusal state. */
export function resolveTurn(turn: ClaudeTurn, refused: boolean): void {
  const { result, stopping } = turn;
  if (stopping) return turn.resolve({ stopReason: "cancelled", usage: result?.usage ?? null });
  if (result?.is_error && !refused) {
    return turn.reject(new Error(String(result.result || result.errors?.join("; ") || "Claude Code failed")));
  }
  turn.resolve({ stopReason: refused ? "refusal" : STOPS[result?.stop_reason] ?? "end_turn", usage: result?.usage ?? null });
}
