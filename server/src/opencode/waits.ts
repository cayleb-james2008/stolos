// What the chats in OpenCode wait for from him, and his answers on the way back. What a helper asks stands in the chat
// that sent the helper out.
import { saysYes } from "../../../opencode/gui/words.ts";
import { answered, askId, cardOf, stepOf, type Waiting } from "./asks.ts";
import type { OpenChats } from "./open.ts";
import type { OpenCodeService } from "./service.ts";
import type { Talk } from "./talk.ts";

/** His rules in OpenCode answer a question the moment it is asked. One that is settled so fast never waited for him, and
 *  nothing is said of it. */
const SETTLE_MS = 300;

type Done = { choice?: string; text?: string; by?: "you" };
/** `chat` shows it, `at` is the one that asked: the same, or a helper's. */
type Open = Waiting & { chat: string; at: string; by?: string; /** It waits for him, really. */ stands?: true; /** His answer, on its way to OpenCode: news of it can come back first. */ said?: Done };

export class Waits {
  private service: OpenCodeService;
  private open: OpenChats;
  /** A chat waits for him now, or no longer. */
  private moved: (id: string) => void;
  private all = new Map<string, Open>();
  /** Settled before it was known here whose it is. */
  private early = new Set<string>();
  /** By chat, the step he said yes to with something for its agent to read first. It then runs without asking, once. */
  private agreed = new Map<string, string>();

  constructor(service: OpenCodeService, open: OpenChats, moved: (id: string) => void) {
    this.service = service;
    this.open = open;
    this.moved = moved;
  }

  private of(chat: string): Open[] {
    return [...this.all.values()].filter((w) => w.chat === chat && w.stands);
  }
  has(chat: string): boolean {
    return this.of(chat).length > 0;
  }
  clear(): void {
    this.agreed.clear();
    this.all.clear();
  }

  /** Asked anew what this one waits for. */
  async read(chat: string, at: string): Promise<void> {
    const [asked, forms] = await Promise.all([this.service.call("GET", "session/" + at + "/permission"), this.service.call("GET", "session/" + at + "/form")]);
    for (const raw of asked.data) await this.add(chat, at, "permission", raw, 0);
    for (const raw of forms.data) await this.add(chat, at, "form", raw, 0);
  }

  async add(chat: string, at: string, kind: Waiting["kind"], raw: any, settle = SETTLE_MS): Promise<void> {
    if (!raw?.id || this.early.delete(raw.id) || this.all.has(raw.id) || (kind === "permission" && (await this.goes(at, raw)))) return;
    const w: Open = { kind, raw, answers: {}, chat, at };
    this.all.set(raw.id, w);
    if (at !== chat) w.by = (await this.service.call("GET", "session/" + at)).data.title || "A helper";
    if (settle) await new Promise((done) => setTimeout(done, settle));
    // Settled in the meantime.
    if (!this.all.has(raw.id)) return;
    w.stands = true;
    this.card(this.open.get(chat), w);
    this.moved(chat);
  }
  /** He has said yes to exactly this step, and its agent has read what he said with it. */
  private async goes(at: string, raw: any): Promise<boolean> {
    if (this.agreed.get(at) !== stepOf(raw)) return false;
    this.agreed.delete(at);
    return this.service.call("POST", "session/" + at + "/permission/" + encodeURIComponent(raw.id) + "/reply", { decision: "once" }).then(() => true, () => false);
  }
  private card(talk: Talk | undefined, w: Open): void {
    talk?.ask(askId(w), cardOf(w, w.by), w.raw.metadata?.tool?.id);
  }

  done(request: string, how: Done): void {
    const w = this.all.get(request);
    if (!w) {
      this.early.add(request);
      for (const old of [...this.early].slice(0, -50)) this.early.delete(old);
      return;
    }
    this.all.delete(request);
    this.open.get(w.chat)?.askDone(askId(w), w.said ?? how);
    this.moved(w.chat);
  }
  /** The work in this one has ended, and its questions with it. */
  over(at: string): void {
    this.agreed.delete(at);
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
    if (w.kind === "permission" && choice === "reply" && saysYes(text ?? "")) this.agreed.set(w.at, stepOf(w.raw));
    const said: Done = { choice, text, by: "you" };
    if (out) {
      w.said = said;
      await this.service.call(out.closes ? "DELETE" : "POST", "session/" + w.at + out.where, out.body).catch((e) => {
        delete w.said;
        throw e;
      });
    }
    const talk = this.open.get(chat);
    talk?.askDone(ask, said);
    w.answers = tried.answers;
    if (out) this.all.delete(w.raw.id);
    else this.card(talk, w);
    this.moved(chat);
  }
}