// "to NAME: words", where NAME is a helper of this run: the engine is told what he means. He never sees that line.
import { toHelper } from "../../../shared/to-helper.ts";

type Event = { type: string; data: Record<string, unknown> };

export function helperNote(log: Event[], message: string): string | null {
  const to = toHelper(log.filter((e) => e.type === "helper").map((e) => ({ name: String(e.data.name) })), message);
  return to && `[Stolos, not the user] He means the helper "${to.helper.name}" of this run, and it answers, not you. Hand on what follows "to ${to.said}:" word for word with your own tool for messaging a helper, which also wakes one that has ended; where there is no such tool, start it again with what it knew. Then say in one line what came back.`;
}