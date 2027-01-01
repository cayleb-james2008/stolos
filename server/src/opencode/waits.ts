// What the chats in OpenCode wait for from him, and his answers on the way back. What a helper asks stands in the chat
// that sent the helper out.
import { answered, askId, cardOf, type Waiting } from "./asks.ts";
import type { OpenChats } from "./open.ts";
import type { OpenCodeService } from "./service.ts";
import type { Talk } from "./talk.ts";

type Done = { choice?: string; text?: string; by?: "you" };
/** `chat` shows it, `at` is the one that asked: the same, or a helper's. */
type Open = Waiting & { chat: string; at: string; by?: string };

export class Waits {
  private service: OpenCodeService;
  private open: OpenChats;
  /** A chat waits for him now, or no longer. */
  private moved: (id: string) => void;
  private all = new Map<string, Open>();

  constructor(service: OpenCodeService, open: OpenChats, moved: (id: string) => void) {
    this.service = service;
    this.open = open;
    this.moved = moved;
  }

  private of(chat: string): Open[] {
    return [...this.all.values()].filter((w) => w.chat === chat);
  }
  has(chat: string): boolean {
    return this.of(chat).length > 0;
  }
  clear(): void {
    this.all.clear();
  }

  /** Asked anew what this one waits for. */
  async read(chat: string, at: string): Promise<void> {
    const [asked, forms] = await Promise.all([this.service.call("GET", "session/" + at + "/permission"), this.service.call("GET", "session/" + at + "/form")]);
    for (const raw of asked.data) await this.add(chat, at, "permission", raw);
    for (const raw of forms.data) await this.add(chat, at, "form", raw);
  }

  async add(chat: string, at: string, kind: Waiting["kind"], raw: any): Promise<void> {
    if (!raw?.id || this.all.has(raw.id)) return;
    const w: Open = { kind, raw, answers: {}, chat, at };
    this.all.set(raw.id, w);
    if (at !== chat) w.by = (await this.service.call("GET", "session/" + at)).data.title || "A helper";
    // Settled in the meantime.
    if (!this.all.has(raw.id)) return;
    this.card(this.open.get(chat), w);
    this.moved(chat);
  }
  private card(talk: Talk | undefined, w: Open): void {
    talk?.ask(askId(w), cardOf(w, w.by), w.raw.metadata?.tool?.id);
  }

  done(request: string, how: Done): void {
    const w = this.all.get(request);
    if (!w) return;
    this.all.delete(request);
    this.open.get(w.chat)?.askDone(askId(w), how);
    this.moved(w.chat);
  }
  /** The work in this one has ended, and its questions with it. */
  over(at: string): void {
    for (const w of [...this.all.values()]) if (w.at === at) this.done(w.raw.id, {});
  }

  show(talk: Talk): void {
    for (const w of this.of(talk.sessionId)) this.card(talk, w);
  }

  async answer(chat: string, ask: string, choice: string, text?: string): Promise<void> {
    const w = this.of(chat).find((x) => askId(x) === ask);
    if (!w) throw Object.assign(new Error("That question is already settled"), { status: 409 });
    const tried: Waiting = { ...w, answers: { ...w.answers } };
    const out = answered(tried, choice, text);
    if (out) await this.service.call(out.closes ? "DELETE" : "POST", "session/" + w.at + out.where, out.body);
    const talk = this.open.get(chat);
    talk?.askDone(ask, { choice, text, by: "you" });
    w.answers = tried.answers;
    if (out) this.all.delete(w.raw.id);
    else this.card(talk, w);
    this.moved(chat);
  }
}