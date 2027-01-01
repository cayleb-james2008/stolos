// The chats of OpenCode he has open here: read when he opens one, and kept up to date while it is among the last few.
import { ticksFromRunPage } from "../../../opencode/gui/parse.ts";
import { Crew } from "./crew.ts";
import { Talk } from "./talk.ts";
import type { FileStatus, FleetEvent } from "./shapes.ts";
import { joined } from "./steps.ts";
import type { OpenCodeService } from "./service.ts";

const HOT = 6;
const SHOWN = 4;
/** Messages read in one go. The pictures in them make them heavy. */
const PAGE = 50;
/** As many at least, if there are that many, or the screen would stay half empty. */
const LEAST = 20;
/** A request longer than this is cut there. */
const PAGE_MAX = 200;
const REPORTS = 24;
/** While it works its run page is looked at this often. */
const PAGE_MS = 5_000;
const ASIDE = new Set(["system", "synthetic", "skill", "agent-switched", "model-switched", "location-switched"]);

/** Newest first: the place from which on everything belongs to whole requests, or -1. */
function requestStart(got: any[], all: boolean): number {
  for (let i = got.length - 1; i >= 0; i--) {
    if (got[i].type !== "user") continue;
    const older = got.slice(i + 1).find((m) => !ASIDE.has(m.type));
    if (older ? older.type === "idle" || (older.type === "assistant" && older.finish && older.finish !== "tool-calls") : all) return i;
  }
  return -1;
}

type Past = { cursor: string | null; rest: any[] };

export class OpenChats {
  readonly crew: Crew;
  private service: OpenCodeService;
  private send: (ev: FleetEvent) => void;
  private works: (id: string) => boolean;
  private size: (id: string) => number;
  private pageOf: (id: string) => Promise<string>;
  private paged = new Map<string, number>();
  private talks = new Map<string, Talk>();
  private past = new Map<string, Past>();
  /** Looks that wait for their moment, and the one look a chat may have under way. */
  private soon = new Map<string, NodeJS.Timeout>();
  private chain = new Map<string, Promise<unknown>>();
  /** How long the last look at each chat took. */
  private took = new Map<string, number>();

  constructor(service: OpenCodeService, given: { send: (ev: FleetEvent) => void; works: (id: string) => boolean; size: (id: string) => number; page: (id: string) => Promise<string> }) {
    this.service = service;
    this.pageOf = given.page;
    this.send = given.send;
    this.works = given.works;
    this.size = given.size;
    this.crew = new Crew(service, { works: given.works, talk: (id) => this.talks.get(id) });
  }

  /** A picture a step gave back, by the name `Talk` gave it: the message, the step in it, and which of its parts. */
  async picture(id: string, name: string): Promise<{ type: string; bytes: Buffer } | null> {
    const [, message, step, nth] = /^(msg_\w+)-(\d+)-(\d+)$/.exec(name) ?? [];
    if (!message) return null;
    const key = id + "/" + message;
    let read = this.shown.get(key);
    if (!read) {
      this.shown.set(key, (read = this.service.call("GET", "session/" + id + "/message/" + message).then((r) => r.data)));
      read.catch(() => this.shown.delete(key));
      for (const old of [...this.shown.keys()].slice(0, -SHOWN)) this.shown.delete(old);
    }
    const part = (await read)?.content?.[Number(step)]?.state?.content?.[Number(nth)];
    const [, type, data] = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/s.exec(String(part?.uri ?? "")) ?? [];
    return type ? { type, bytes: Buffer.from(data!, "base64") } : null;
  }
  /** The messages whose pictures were asked for last: several pictures are often in one. */
  private shown = new Map<string, Promise<any>>();

  get(id: string): Talk | undefined {
    return this.talks.get(id);
  }
  ids(): string[] {
    return [...this.talks.keys()];
  }
  forget(id: string): void {
    this.talks.delete(id);
    this.past.delete(id);
  }
  /** One thing at a time in each chat, so nothing is read twice or out of order. */
  private inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    const next = (this.chain.get(id) ?? Promise.resolve()).catch(() => {}).then(work);
    this.chain.set(id, next);
    return next;
  }

  /** A chat that gets its first words now: there is nothing to read yet. */
  fresh(id: string): Talk {
    const talk = new Talk(id, Date.now(), this.send);
    talk.size = this.size(id);
    this.keep(id, talk, { cursor: null, rest: [] });
    return talk;
  }

  private keep(id: string, talk: Talk, past: Past): void {
    this.talks.delete(id);
    this.talks.set(id, talk);
    this.past.set(id, past);
    for (const old of [...this.talks.keys()].slice(0, -HOT)) this.forget(old);
  }

  open(id: string): Promise<Talk> {
    return this.inTurn(id, async () => {
      const known = this.talks.get(id);
      if (known) {
        this.keep(id, known, this.past.get(id)!);
        return known;
      }
      const [page, rec] = await Promise.all([this.page(id, { cursor: null, rest: [] }, true), this.service.call("GET", "session/" + id).then((r) => r.data)]);
      const talk = new Talk(id, Date.now());
      talk.size = this.size(id);
      // He went back to before this message: what follows it waits to be dropped.
      talk.until = rec.revert?.messageID ?? "";
      const last = page.messages.findIndex((m) => m.id === talk.until);
      if (last >= 0) page.messages.length = last;
      // Cut in the middle of a request, which then began when the chat last got to work.
      if (page.cut && !page.messages.some((m) => m.type === "idle")) talk.since = rec.time.busy ?? 0;
      await this.fill(talk, page.messages);
      if (!this.works(id)) talk.end(page.messages.at(-1)?.time?.created ?? Date.now(), "end_turn");
      talk.live(this.send);
      // The repository's own account may take a while, and the steps have said most of it.
      for (const t of talk.turns.slice(-3)) void this.changed(talk, t.id).catch(() => {});
      this.boxes(talk);
      this.keep(id, talk, page.past);
      return talk;
    });
  }

  /** The boxes of its run page, as the panel in OpenCode shows them too. */
  private boxes(talk: Talk): void {
    const id = talk.sessionId;
    if (talk.working && Date.now() - (this.paged.get(id) ?? 0) < PAGE_MS) return;
    this.paged.set(id, Date.now());
    void this.pageOf(id).then((text) => talk.page(ticksFromRunPage(text))).catch(() => {});
  }

  /** The requests before the ones that are shown. */
  earlier(id: string): Promise<FleetEvent[]> {
    return this.inTurn(id, async () => {
      const talk = this.talks.get(id), past = this.past.get(id);
      if (!talk || !past || !this.hasEarlier(id)) return [];
      const page = await this.page(id, past);
      const old = new Talk(id, 0);
      await this.fill(old, page.messages);
      old.end(page.messages.at(-1)?.time?.created ?? 0, "end_turn");
      const first = talk.log[0]?.seq ?? Date.now();
      old.log.forEach((ev, i) => (ev.seq = first - old.log.length + i));
      talk.log.unshift(...old.log);
      talk.turns.unshift(...old.turns);
      this.past.set(id, page.past);
      return old.log;
    });
  }
  hasEarlier(id: string): boolean {
    const past = this.past.get(id);
    return Boolean(past && (past.cursor || past.rest.length));
  }

  private async page(id: string, from: Past, first = false): Promise<{ messages: any[]; past: Past; cut: boolean }> {
    const got = [...from.rest];
    let cursor = from.cursor;
    while ((first || cursor) && got.length < PAGE_MAX && (got.length < PAGE || requestStart(got, false) < LEAST)) {
      const r = await this.service.call("GET", "session/" + id + "/message?limit=" + PAGE + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "&order=desc"));
      got.push(...r.data);
      cursor = r.data.length ? (r.cursor?.next ?? null) : null;
      first = false;
    }
    const at = requestStart(got, !cursor);
    const cut = at < 0 ? got.length : at + 1;
    return { messages: got.slice(0, cut).reverse(), past: { cursor, rest: got.slice(cut) }, cut: at < 0 };
  }

  /** Messages and the helpers sent out between them, in the order it happened. */
  private async fill(talk: Talk, messages: any[]): Promise<void> {
    const from = messages[0]?.time?.created ?? 0, to = messages.at(-1)?.time?.created ?? 0;
    const sent = (await this.crew.of(talk.sessionId)).filter((c) => c.time.created >= from && c.time.created <= to + 60_000);
    const helpers = await Promise.all(sent.map((c, i) => this.crew.row(c, i < REPORTS)));
    const left = helpers.sort((a, b) => a.startedAt - b.startedAt);
    for (const m of messages) {
      while (left.length && left[0]!.startedAt < (m.time?.created ?? 0)) talk.helper(left[0]!, left.shift()!.startedAt);
      talk.take([m]);
    }
    for (const h of left) talk.helper(h, h.startedAt);
  }

  /** Reads what is new, a moment from now: news comes in bursts. */
  look(id: string, messageId?: string, ms = 150): void {
    if (!this.talks.has(id)) return;
    const key = id + (messageId ?? "");
    if (this.soon.has(key)) return;
    const wait = ms && Math.max(ms, Math.min(2_000, (this.took.get(id) ?? 0) * 6));
    this.soon.set(key, setTimeout(() => {
      this.soon.delete(key);
      void this.inTurn(id, async () => {
        const from = Date.now();
        await this.read(id, messageId);
        this.took.set(id, Date.now() - from);
      }).catch(() => {});
    }, wait));
  }

  private async read(id: string, messageId?: string): Promise<void> {
    const talk = this.talks.get(id);
    if (!talk) return;
    if (messageId && talk.knows(messageId)) {
      const one = [(await this.service.call("GET", "session/" + id + "/message/" + messageId)).data];
      talk.take(one);
      return this.boxes(talk);
    }
    // What waits is read before what was said: words on their way from one to the other are then in both, never in neither.
    const waiting = this.works(id) || talk.waiting ? (await this.service.call("GET", "session/" + id + "/inbox")).data : [];
    const got: any[] = [];
    let cursor: string | null = null;
    do {
      const r: any = await this.service.call("GET", "session/" + id + "/message?limit=12" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "&order=desc"));
      got.push(...r.data);
      cursor = r.data.length ? (r.cursor?.next ?? null) : null;
    } while (cursor && got.length < PAGE_MAX && !got.some((m) => talk.knows(m.id)) && talk.log.length);
    const until = talk.until ? got.findIndex((m) => m.id === talk.until) : -1;
    if (until >= 0) got.splice(0, until + 1);
    const turn = talk.turns.at(-1)?.id;
    talk.waits(waiting);
    this.boxes(talk);
    talk.take([...got].reverse());
    talk.settle();
    if (this.works(id)) talk.goes(got[0]);
    const ended = talk.turns.filter((t) => t.id === turn || !turn).at(-1);
    if (ended && !talk.working) void this.changed(talk, ended.id).catch(() => {});
  }

  /** The work has ended, whether or not that is written down yet. */
  ended(id: string, why: string, error?: string): void {
    void this.inTurn(id, async () => {
      await this.read(id).catch(() => {});
      const talk = this.talks.get(id);
      if (talk?.working && !this.works(id)) talk.end(Date.now(), why, error);
    }).catch(() => {});
  }

  /** What a request changed by the repository's own account, which also knows what commands did to files. */
  private async changed(talk: Talk, turnId: string): Promise<void> {
    const files = await this.diff(talk.sessionId, turnId).catch(() => []);
    if (!files.length) return;
    const turn = talk.turns.find((t) => t.id === turnId);
    const now = JSON.stringify(files.map((f) => [f.file, f.additions, f.deletions]));
    if (turn && turn.said !== now) {
      turn.said = now;
      turn.files = new Map(files.map((f) => [f.file, f]));
      talk.changed(turnId, files);
    }
  }
  private async diff(id: string, from: string, to?: string): Promise<FileStatus[]> {
    return (await this.service.call("GET", "session/" + id + "/diff?from=" + from + (to ? "&to=" + to : ""))).data;
  }

  /** The files of one request, or of all that are shown. */
  async files(id: string, turn: string): Promise<FileStatus[]> {
    const turns = (await this.open(id)).turns;
    if (turn !== "all") return [...(turns.find((t) => t.id === turn)?.files.values() ?? [])];
    const whole = turns.length ? await this.diff(id, turns[0]!.id, turns.at(-1)!.id).catch(() => []) : [];
    // A folder without Git has no account of its own.
    return whole.length ? whole : joined(turns.flatMap((t) => [...t.files.values()]));
  }
}