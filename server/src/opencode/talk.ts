// One chat of OpenCode as the events Stolos draws. It remembers what it has sent of each message, so loading a chat and
// following it live are the same: hand it messages, and what is new goes out.
import { lastCheck } from "../../../opencode/gui/checks.ts";
import type { Tick } from "../../../opencode/gui/parse.ts";
import type { FileStatus, FleetEvent, Helper } from "./shapes.ts";
import { modelKey } from "./shapes.ts";
import { filesOf, joined, stepsOf } from "./steps.ts";

type Turn = { id: string; at: number; files: Map<string, FileStatus>; said?: string; steps: Map<string, FileStatus[]> };
/** What has gone out of one message: letters by piece of text, and how each step stood. `turn` is the request it came in,
 *  for the newest messages are read again and again, also when the next one is under way. */
type Known = { text: Map<number, number>; steps: Map<string, string>; turn?: Turn; used?: number; over?: true; check?: string };

const PICTURE = /^image\/(png|jpeg|webp|gif)$/;
const PLAN: Record<string, string> = { completed: "done", in_progress: "doing" };

/** OpenCode adds the path of a file to his words; the words as he wrote them stand beside that. */
function said(m: any): { text: string; images?: unknown[]; files?: string[] } {
  const files: any[] = Array.isArray(m.files) ? m.files : [], added: any[] = Array.isArray(m.metadata?.attachments) ? m.metadata.attachments : [];
  const images = files.filter((f) => PICTURE.test(f?.mime) && typeof f.data === "string").map((f) => ({ mimeType: f.mime, data: f.data, ...(f.name ? { name: f.name } : {}) }));
  const others = [...added, ...files].filter((f) => !PICTURE.test(f?.mime) && !f?.mention && typeof f?.name === "string" && f.name).map((f) => f.name.split("/").pop());
  return { text: String(m.metadata?.displayText ?? m.text ?? ""), ...(images.length ? { images } : {}), ...(others.length ? { files: others } : {}) };
}

const NOTHING = /nothing to compact/i;
const unsummed = (why: unknown): string => "The chat could not be summed up" + (typeof why !== "string" || !why ? "." : /no summary|required template/i.test(why) ? ": its model gave no usable summary. Nothing in it has changed." : ": " + why);

export class Talk {
  readonly sessionId: string;
  log: FleetEvent[] = [];
  /** What each request changed, by the id of his message. */
  readonly turns: Turn[] = [];
  readonly helpers = new Map<string, Helper>();
  private seq: number;
  private send: (ev: FleetEvent) => void;
  private known = new Map<string, Known>();
  /** Pieces of text whose first letter was seen here: their letters come one by one. */
  private letters = new Map<string, number>();
  /** Words he added to running work, not taken in yet. */
  private added = new Set<string>();
  private turn: Turn | null = null;
  /** When its last answer was complete, while nothing has come after it. */
  private answered = 0;
  /** The end of the last work went out already; OpenCode writes it down a moment later. */
  private told = false;
  private model = "";
  /** Room for how much its model can hold, once known. */
  size = 0;
  /** When the first request began, if its start is not among the messages. */
  since = 0;
  /** He went back to before this message. */
  until = "";

  constructor(sessionId: string, seq: number, send: (ev: FleetEvent) => void = () => {}) {
    this.sessionId = sessionId;
    this.seq = seq;
    this.send = send;
  }

  /** What was read back is not sent again; from here on all of it is. */
  live(send: (ev: FleetEvent) => void): void {
    this.send = send;
  }

  knows(id: string): boolean {
    return this.known.has(id);
  }
  get working(): boolean {
    return this.turn !== null;
  }
  get waiting(): boolean {
    return this.added.size > 0;
  }

  emit(type: string, data: Record<string, unknown>, at = Date.now()): void {
    const ev = { seq: ++this.seq, at, sessionId: this.sessionId, type, data };
    this.log.push(ev);
    this.send(ev);
  }

  /** Messages in the order they were said. */
  take(messages: any[]): void {
    for (const m of messages) if (m?.id) this.one(m);
  }

  private begin(id: string, at: number): void {
    if (this.turn) return;
    this.answered = 0;
    this.told = false;
    this.turn = { id, at: this.since || at, files: new Map(), steps: new Map() };
    this.turns.push(this.turn);
    this.emit("turn.started", { turnId: id }, this.since || at);
    this.since = 0;
    if (this.boxes.length) this.emit("plan", { steps: this.boxes, asked: true });
  }
  /** It works, and its model has not said a thing yet. A helper that came back can begin that, he need not. */
  goes(newest: any): void {
    if (newest?.id && !["idle", "compaction"].includes(newest.type)) this.begin(newest.id, Number(newest.time?.created) || Date.now());
  }

  end(at: number, stopReason: string, error?: string): void {
    const turn = this.turn;
    if (!turn) return;
    this.turn = null;
    this.told = true;
    this.letters.clear();
    turn.files = new Map(joined([...turn.files.values(), ...[...turn.steps.values()].flat()]).map((f) => [f.file, f]));
    if (turn.files.size) this.changed(turn.id, [...turn.files.values()], at);
    if (stopReason === "cancelled") this.emit("notice", { text: "Stopped", tone: "info" }, at);
    const going = [...this.helpers.values()].filter((h) => h.state === "working").length;
    this.emit("turn.ended", { turnId: turn.id, stopReason, model: this.model, connection: "opencode", ...(error ? { error } : {}), ...(going ? { going } : {}) }, at);
  }

  changed(turnId: string, files: FileStatus[], at = Date.now()): void {
    const list = files.map((f) => ({
      path: f.file, status: f.status === "added" ? "added" : f.status === "deleted" ? "deleted" : "changed",
      added: f.additions ?? 0, removed: f.deletions ?? 0, binary: false, size: 0,
    }));
    this.emit("changes", { turnId, from: "", to: "", files: list }, at);
  }

  private one(m: any): void {
    const at = Number(m.time?.created) || Date.now();
    const before = this.known.get(m.id);
    const known: Known = before ?? { text: new Map(), steps: new Map() };
    if (!before) this.known.set(m.id, known);
    if (m.type === "assistant") return this.answer(m, known, at, !before);
    if (m.type === "compaction") {
      if (known.over || (before && m.status === "running")) return;
      // It takes a while, so the chat says that it began. The line about how it went takes the place of that one.
      const line = (text: string, more: object) => this.emit("notice", { text, tone: "info", about: m.id, ...more }, at);
      if (m.status === "running") return line("Summing up the chat so it can go on.", {});
      known.over = true;
      if (m.status === "completed") return line("The chat so far was summed up, so there is room again.", { summed: true });
      return NOTHING.test(m.error?.message) ? line("There is nothing to sum up yet.", {}) : line(unsummed(m.error?.message), { tone: "error" });
    }
    if (before) return;
    if (m.type === "user") {
      const waited = this.added.delete(m.id);
      if (waited && this.turn) return this.emit("turn.taken", { ids: [m.id] }, at);
      // The answer before was complete, so this is a request of its own.
      if (this.turn && this.answered) this.end(this.answered, "end_turn");
      if (!this.turn) {
        // What waited when the work was stopped goes on as his next request.
        this.emit("user.message", { ...said(m), message: m.id, ...(waited ? { again: [m.id] } : {}) }, at);
        return this.begin(m.id, at);
      }
      this.emit("turn.steered", { ...said(m), id: m.id }, at);
      this.emit("turn.taken", { ids: [m.id] }, at);
    } else if (m.type === "idle") {
      const why = m.outcome === "interrupted" ? "cancelled" : m.outcome === "failed" ? "error" : "end_turn";
      // Stopped before it said a word: his helpers came back, or were stopped with it. Read back later it still was stopped.
      if (!this.turn && !this.told && why !== "end_turn" && this.turns.length) this.begin(m.id, at);
      this.end(at, why, m.error?.message ?? (why === "error" ? "The model stopped with an error." : undefined));
      this.told = false;
    } else if (m.type === "shell" && m.command) this.emit("notice", { text: "You ran: " + String(m.command).slice(0, 300), tone: "info" }, at);
  }

  private answer(m: any, known: Known, at: number, first: boolean): void {
    // Work can begin without a word of his: a helper came back, or a job ended.
    if (first) this.begin(m.id, at);
    known.turn ??= this.turn ?? undefined;
    this.model = modelKey(m.model) ?? this.model;
    this.answered = m.finish && m.finish !== "tool-calls" ? (m.time?.completed ?? at) : 0;
    let nth = -1;
    for (const [place, part] of (Array.isArray(m.content) ? m.content : []).entries()) {
      if (part?.type === "text") {
        const text = String(part.text ?? "");
        const had = known.text.get(++nth) ?? 0;
        if (this.letters.has(m.id + ":" + nth) || text.length <= had) continue;
        known.text.set(nth, text.length);
        this.emit("message.delta", { messageId: m.id + ":" + nth, role: "agent", text: text.slice(had) }, at);
      } else if (part?.type === "tool") {
        this.step(part, known, at);
        this.shows(part, known, m.id + "-" + place, at);
      }
    }
    const check = lastCheck([m]), now = check ? JSON.stringify(check) : undefined;
    if (check && now !== known.check) this.emit("last.check", { ...check }, at);
    known.check = now;
    const t = m.tokens;
    const used = t ? t.input + t.output + (t.cache?.read ?? 0) + (t.cache?.write ?? 0) : 0;
    if (used && used !== known.used && this.size) this.emit("usage", { used, size: this.size }, at);
    known.used = used;
  }

  /** The pictures a step gave back. Only their names go out: each is read from OpenCode when the screen shows it. */
  private shows(part: any, known: Known, where: string, at: number): void {
    if (known.steps.has(where) || part.state?.status !== "completed") return;
    const names = (Array.isArray(part.state.content) ? part.state.content : []).flatMap((c: any, i: number) => (c?.type === "file" && PICTURE.test(c.mime) && String(c.uri).startsWith("data:") ? [where + "-" + i] : []));
    if (!names.length) return;
    known.steps.set(where, "shown");
    this.emit("tool.pictures", { names }, part.time?.completed ?? at);
  }

  private step(part: any, known: Known, at: number): void {
    const began = part.time?.created ?? at, over = part.time?.completed;
    for (const tool of stepsOf(part)) {
      const now = tool.status + (tool.diff ? "+" : "") + (tool.content?.length ?? 0);
      const was = known.steps.get(tool.toolCallId);
      if (was === now) continue;
      known.steps.set(tool.toolCallId, now);
      this.emit(was === undefined ? "tool.call" : "tool.update", { tool }, was === undefined ? began : Date.now());
      // Read back later, a long step still shows how long it took.
      if (was === undefined && over && over - began > 500) this.emit("tool.update", { tool: { toolCallId: tool.toolCallId, status: tool.status } }, over);
    }
    if (part.name === "question") this.asked(part, began, over);
    if (part.name === "todowrite" && Array.isArray(part.state?.input?.todos) && !this.boxes.length) {
      const steps = part.state.input.todos.map((x: any) => ({ text: String(x?.content ?? ""), state: PLAN[x?.status] ?? "todo" }));
      const now = JSON.stringify(steps);
      if (known.steps.get(part.id) !== now) this.emit("plan", { steps }, began);
      known.steps.set(part.id, now);
    }
    if (over) known.turn?.steps.set(part.id, filesOf(part));
  }

  /** Words as they are written. Only a piece whose start was seen goes letter by letter; any other is read again whole.
   *  Says whether it was taken. */
  words(how: "started" | "delta" | "ended", messageId: string, nth: number, text = ""): boolean {
    const known = this.known.get(messageId);
    const key = messageId + ":" + nth;
    if (!known || !this.turn) return false;
    if (how === "started") {
      if (known.text.has(nth)) return false;
      this.letters.set(key, 0);
      return true;
    }
    const had = this.letters.get(key);
    if (had === undefined) return false;
    const more = how === "delta" ? text : text.slice(had);
    if (more) this.emit("message.delta", { messageId: key, role: "agent", text: more });
    this.letters.set(key, had + more.length);
    if (how === "ended") {
      known.text.set(nth, had + more.length);
      this.letters.delete(key);
    }
    return true;
  }

  /** Words of his that wait for the next step of running work. */
  waits(items: any[]): void {
    const now = new Set(items.filter((i) => i?.type === "user").map((i) => i.id));
    for (const item of items) {
      if (item?.type !== "user" || this.added.has(item.id) || this.known.has(item.id) || !this.turn) continue;
      this.added.add(item.id);
      this.emit("turn.steered", { ...said({ ...item.payload }), id: item.id });
      this.emit("turn.held", { id: item.id });
    }
    // Neither waiting nor said: he took it back, here or in OpenCode.
    for (const id of this.added) if (!now.has(id) && !this.known.has(id)) this.gone.add(id);
  }
  /** Left the queue; whether it was said shows with the next messages. */
  private gone = new Set<string>();
  settle(): void {
    for (const id of this.gone) if (this.added.delete(id)) this.emit("turn.withdrawn", { id });
    this.gone.clear();
  }

  /** Questions by id, and whether each is settled. */
  private asks = new Map<string, boolean>();
  /** The steps whose question was seen here as it was asked. */
  private seen = new Set<string>();
  ask(id: string, card: object, step?: string, at?: number): void {
    if (this.asks.has(id)) return;
    this.asks.set(id, false);
    if (step) this.seen.add(step);
    this.emit("ask", { id, ...card }, at);
  }
  askDone(id: string, how: { choice?: string; text?: string; by?: "you" }, at?: number): void {
    if (this.asks.get(id) !== false) return;
    this.asks.set(id, true);
    this.emit("ask.done", { id, choice: how.choice ?? null, ...(how.text ? { text: how.text } : {}), by: how.by ?? "stolos" }, at);
  }

  /** Read back later, a question stands there with what he said to it. */
  private asked(part: any, began: number, over?: number): void {
    const questions = part.state?.input?.questions;
    if (!over || this.seen.has(part.id) || !Array.isArray(questions)) return;
    this.seen.add(part.id);
    questions.forEach((q: any, i: number) => {
      const id = part.id + ":" + i, words = part.state.metadata?.answers?.[i];
      this.ask(id, { kind: "question", from: "coordinator", title: String(q?.question || q?.header || "A question"), options: [], freeText: true }, undefined, began);
      this.askDone(id, { text: Array.isArray(words) ? words.join(", ") : undefined, by: "you" }, over);
    });
  }

  helper(h: Helper, at = Date.now()): void {
    if (JSON.stringify(this.helpers.get(h.id)) === JSON.stringify(h)) return;
    this.helpers.set(h.id, h);
    // It stands with the request that sent it out, also when it was heard of only after that was over.
    const sent = this.turns.findLast((t) => t.at <= h.startedAt);
    this.emit("helper", { ...h, ...(sent ? { turnId: sent.id } : {}) }, at);
  }

  /** What he asked for, from the run page that names this chat. */
  private boxes: { text: string; state: "done" | "todo" }[] = [];
  page(ticks: Tick[]): void {
    const now = ticks.map((t) => ({ text: t.text, state: t.done ? ("done" as const) : ("todo" as const) }));
    if (JSON.stringify(now) === JSON.stringify(this.boxes)) return;
    this.boxes = now;
    this.emit("plan", { steps: now, asked: true });
  }
}