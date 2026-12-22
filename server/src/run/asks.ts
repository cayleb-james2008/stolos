import { uid } from "../util.ts";
import type { DiffPreview } from "../types.ts";

export type AskOption = { id: string; label: string; tone: "primary" | "plain" | "danger"; text?: string; pick?: boolean };
export type AskCard = {
  kind: "outside" | "edit" | "command" | "tool" | "question";
  from: string;
  title: string;
  detail?: string;
  command?: string;
  diff?: DiffPreview;
  options: AskOption[];
  freeText?: boolean;
};
/** choice null means the card was closed without his answer (stop, close, restart). */
export type Answer = { choice: string | null; text?: string };

type Emit = (type: string, data: Record<string, unknown>) => void;

/** Cards that wait for him. Each one settles exactly once. */
export class Asks {
  private open = new Map<string, { card: AskCard; done: (a: Answer) => void }>();
  private emit: Emit;
  private changed: () => void;

  constructor(emit: Emit, changed: () => void) {
    this.emit = emit;
    this.changed = changed;
  }

  get size(): number {
    return this.open.size;
  }

  /** Once `gone` fires, the question no longer matters and its card closes. */
  ask(card: AskCard, gone?: AbortSignal): Promise<Answer> {
    const id = uid("ask");
    return new Promise((done) => {
      this.open.set(id, { card, done });
      this.emit("ask", { id, ...card });
      gone?.addEventListener("abort", () => this.settle(id, { choice: null }, "stolos"), { once: true });
      this.changed();
    });
  }

  answer(id: string, choice: string, text?: string): void {
    const entry = this.open.get(id);
    if (!entry) throw Object.assign(new Error("That question is already settled"), { status: 409 });
    const valid = entry.card.options.some((o) => o.id === choice) || (choice === "reply" && entry.card.freeText && text);
    if (!valid) throw Object.assign(new Error("Unknown choice"), { status: 400 });
    this.settle(id, { choice, ...(text ? { text: text.slice(0, 4000) } : {}) }, "you");
  }

  cancelAll(): void {
    for (const id of [...this.open.keys()]) this.settle(id, { choice: null }, "stolos");
  }

  private settle(id: string, answer: Answer, by: "you" | "stolos"): void {
    const entry = this.open.get(id);
    if (!entry) return;
    this.open.delete(id);
    this.emit("ask.done", { id, ...answer, by });
    this.changed();
    entry.done(answer);
  }
}
