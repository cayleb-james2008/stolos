// What he adds while a turn works waits until the engine has taken it. His Stop sends what still waits as his next
// message, by itself.
import type { PromptImage } from "../types.ts";
import { uid } from "../util.ts";
import { retold } from "./heard.ts";

type Emit = (type: string, data: Record<string, unknown>) => void;
/** Added words no engine has taken. `said`: as he wrote them. `sent`: as they would reach the engine. */
export type Word = { id: string; said: string; sent: string; images: PromptImage[] };
/** Words for the next prompt, with their pictures. */
export type Queued = { text: string; id?: string; images: PromptImage[] };
/** Marks the message that is what he added before Stop: which additions it is, and the words it takes the place of. */
export type Again = { again: string[]; carried: string[] };

export class Additions {
  private open = new Map<string, Word>();
  /** For the next prompt of this turn: the engine takes nothing in while it works, or did not take these. */
  private queued: Queued[] = [];
  /** Those in the prompt that goes out now, and which of them are of earlier work. */
  private leaving: string[] = [];
  private carried: string[] = [];
  private turnId: string;
  private emit: Emit;

  constructor(turnId: string, emit: Emit) {
    this.turnId = turnId;
    this.emit = emit;
  }

  add(said: string, images: PromptImage[] = []): string {
    const id = uid("add");
    this.open.set(id, { id, said, sent: said, images });
    return id;
  }

  /** As they reach the engine, which may be with something beside them. */
  as(id: string, sent: string): void {
    const word = this.open.get(id);
    if (word) word.sent = sent;
  }

  queue(text: string, id?: string, images: PromptImage[] = []): void {
    this.queued.push({ text, id, images });
    // It is still here, not with an engine: he may take it back.
    if (id && this.open.has(id)) this.emit("turn.held", { turnId: this.turnId, id });
  }

  /** He takes one back: only what waits here, never what an engine has. Null when it is gone. */
  takeBack(id: string): Word | null {
    const at = this.queued.findIndex((one) => one.id === id);
    const word = this.open.get(id);
    if (at < 0 || !word) return null;
    this.queued.splice(at, 1);
    this.open.delete(id);
    this.emit("turn.withdrawn", { turnId: this.turnId, id });
    return word;
  }

  /** The words that go out with the next prompt. */
  drain(): Queued[] {
    const out = this.queued.splice(0);
    this.leaving.push(...out.flatMap((one) => one.id ?? []));
    return out;
  }

  /** Additions of earlier work that ride along in this turn's first prompt. */
  carry(ids: string[]): void {
    this.leaving.push(...ids);
    this.carried.push(...ids);
  }

  /** That prompt has left, so the engine has them. */
  left(): void {
    const earlier = this.carried.splice(0);
    const ids = this.leaving.splice(0).filter((id) => this.open.delete(id) || earlier.includes(id));
    if (ids.length) this.emit("turn.taken", { turnId: this.turnId, ids });
  }

  took(id: string): void {
    if (this.open.delete(id)) this.emit("turn.taken", { turnId: this.turnId, ids: [id] });
  }

  get queuedTexts(): string[] {
    return this.queued.map((one) => retold(one.text, one.images));
  }

  get waiting(): Word[] {
    return [...this.open.values()];
  }
}

/** One message of all that still waits, in the order he sent it. */
export const asNext = (words: Word[]): { text: string; images: PromptImage[]; more: Again } => ({
  text: words.map((word) => word.said).filter(Boolean).join("\n\n"),
  images: words.flatMap((word) => word.images),
  more: { again: words.map((word) => word.id), carried: words.map((word) => retold(word.sent, word.images)) },
});
