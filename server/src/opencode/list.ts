// Which chats he has in OpenCode and what happens in them. Only their rows in the list are kept here.
import path from "node:path";
import { createEnds } from "../../../opencode/gui/ends.ts";
import { chatName, isPoorName } from "../../../opencode/gui/names.ts";
import { LEFT_MS, ticksFromRunPage } from "../../../opencode/gui/parse.ts";
import { createPages } from "../../../opencode/pages.ts";
import type { Model } from "../model-catalog.ts";
import type { Events } from "../run/events.ts";
import type { Store } from "../store.ts";
import type { SessionRec } from "../types.ts";
import { resolveVaultPath } from "../vault-path.ts";
import { ChatFolders } from "./folders.ts";
import { Models } from "./models.ts";
import { OpenChats } from "./open.ts";
import { asksFirst } from "./rules.ts";
import { AWAY, type OcEvent, type OpenCodeService } from "./service.ts";
import { modelKey } from "./shapes.ts";
import { StartModel } from "./start-model.ts";
import type { Talk } from "./talk.ts";
import { Tops } from "./tops.ts";
import { Waits } from "./waits.ts";
import { Words } from "./words.ts";

const DAY = 86_400_000;
/** So long a chat stays in the list after the last thing that happened in it. */
const LISTED = 30 * DAY;
/** One he never opened may be the work of a program; it shows this long. */
const UNOPENED = 2 * DAY;
const WAKE_MS = 20_000;
/** So often it is looked for while it does not answer, and so many times in vain before it is started: OpenCode that puts
 *  itself back after an update does that alone. */
const LOOK_MS = 1_500;
const IN_VAIN = 3;
const AT_ONCE = new Set(["session.inbox.enqueued", "session.inbox.delivered", "session.inbox.cancelled", "session.execution.started", "session.step.started"]);
const ENDS: Record<string, string> = { "session.execution.succeeded": "end_turn", "session.execution.failed": "error", "session.execution.interrupted": "cancelled" };
const IN_THE_ROW = /^session\.(created|renamed|viewed|unarchived|moved|model|permissions|execution)|^(permission|form)\./;
const NO_NAME = "New chat";

/** It has no name, or one that says only which skill or page it began with. */
const unnamed = (rec: any): boolean => !rec.title || isPoorName(rec.title);

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms).unref());

export class ChatList {
  /** OpenCode answers, and the list is what it says. */
  here = false;
  readonly open: OpenChats;
  readonly folders: ChatFolders;
  protected store: Store;
  protected events: Events;
  protected service: OpenCodeService;
  protected offer: Models;
  readonly start: StartModel;
  protected waits: Waits;
  protected words: Words;
  protected tops: Tops;
  /** Chats whose helpers he has stopped: until then they do not take up the work again by themselves. */
  protected quiet = new Map<string, number>();
  private ends: ReturnType<typeof createEnds>;
  private working = new Set<string>();
  /** The chats that are being summed up on his word. Called with the reason when that fails. */
  protected summing = new Map<string, (failed?: string) => void>();
  /** When each chat last came to rest: that is what he has seen once he opens it. */
  protected rest = new Map<string, number>();
  /** The ones he has looked at, which a program's own chats are not. */
  private opened = new Set<string>();
  private rows = new Map<string, NodeJS.Timeout>();
  private offering: NodeJS.Timeout | undefined;
  private line: AbortController | null = null;
  private closed = false;
  /** A screen of Stolos is open. */
  private watched: () => boolean;

  constructor({ store, events, service, watched = () => false }: { store: Store; events: Events; service: OpenCodeService; watched?: () => boolean }) {
    this.watched = watched;
    this.store = store;
    this.events = events;
    this.service = service;
    this.folders = new ChatFolders(store);
    this.offer = new Models(service);
    this.start = new StartModel(store, (id) => this.opened.has(id), () => this.offer.usual);
    this.words = new Words(service);
    this.tops = new Tops(service, (id) => this.working.has(id));
    const page = createPages(() => path.join(resolveVaultPath(store.state.settings?.vaultPath).path, "runs"));
    this.open = new OpenChats(service, { send: (ev) => events.pass(ev), works: (id) => this.working.has(id), size: (id) => this.offer.size(store.getSession(id)?.model), page });
    this.waits = new Waits(service, this.open, (id) => this.row(id));
    const messages = async (id: string, limit: number) => (await service.call("GET", "session/" + id + "/message?order=desc&limit=" + limit)).data;
    this.ends = createEnds({ messages, page: async (id) => ticksFromRunPage(await page(id)) });
    // How they stood when Stolos last ran says nothing now.
    for (const s of store.state.sessions) if (s.inOpenCode) s.status = "idle";
    void this.follow();
  }

  close(): void {
    this.closed = true;
    this.line?.abort();
    for (const timer of [...this.rows.values(), this.offering]) clearTimeout(timer);
  }

  private async follow(): Promise<void> {
    for (let vain = 1; !this.closed; vain++) {
      try {
        this.line = new AbortController();
        for await (const ev of this.service.events(this.line.signal)) {
          if (ev.type !== "server.connected") this.hear(ev);
          else {
            vain = 0;
            await this.all();
          }
        }
      } catch {
        // not running, or the line broke: asked again in a moment
      }
      this.here = false;
      // His chats are there as soon as he opens Stolos, whether or not he has opened OpenCode.
      if (vain >= IN_VAIN && this.watched() && this.startable) this.service.wake();
      if (!this.closed) await pause(LOOK_MS);
    }
  }

  /** Its server does not answer but can be started, without its window: it did answer here before. (The file it registers
   *  itself in goes when it ends, and an OpenCode too old for such a server never had chats here.) */
  protected get startable(): boolean {
    return this.service.installed && this.store.state.sessions.some((s) => s.inOpenCode);
  }

  /** OpenCode answers, or is started and waited for. */
  protected async needed(): Promise<void> {
    if (this.here) return;
    for (let waited = 0; waited < WAKE_MS && !this.here && this.service.wake(); waited += 250) await pause(250);
    if (!this.here) throw Object.assign(new Error(AWAY), { status: 503 });
  }

  // ---- what there is ----
  private async recent(): Promise<any[]> {
    const since = Date.now() - LISTED;
    const out: any[] = [];
    for (let where = "session?parentID=null&archived=false&order=desc&limit=200"; where && out.length < 4_000; ) {
      const r = await this.service.call("GET", where);
      out.push(...r.data);
      where = r.cursor?.next && r.data.length && r.data.at(-1).time.updated >= since ? "session?cursor=" + encodeURIComponent(r.cursor.next) : "";
    }
    return out.filter((rec) => rec.time.updated >= since);
  }

  private async all(): Promise<void> {
    const [active, recs] = await Promise.all([this.service.call("GET", "session/active"), this.recent()]);
    this.working = new Set(Object.keys(active.data));
    this.waits.clear();
    this.tops.clear();
    await Promise.all([...[...this.working].map(async (id) => {
      const top = await this.tops.of(id);
      if (top !== id) this.tops.note(top, id);
      await this.waits.read(top, id);
    }), ...recs.filter((rec) => unnamed(rec) && this.his(rec)).map((rec) => this.words.first(rec.id))].map((one) => one.catch(() => {})));
    const listed = new Set<string>();
    for (const rec of recs) if (this.his(rec) && this.put(rec, false)) listed.add(rec.id);
    for (const s of this.store.listSessions()) {
      if (!s.inOpenCode || !s.turns || listed.has(s.id)) continue;
      // One he began here stays as long as OpenCode has it.
      const rec = s.mine ? await this.service.call("GET", "session/" + s.id).then((r) => r.data, (e) => (e.status === 404 ? null : undefined)) : null;
      if (rec === undefined || (rec && !rec.time.archived && this.put(rec, false))) continue;
      this.store.dropSession(s.id);
    }
    this.folders.prune();
    void this.models().catch(() => {});
    this.here = true;
    this.events.broadcast("state.changed", {});
    for (const id of this.open.ids()) this.again(id);
  }

  /** What was read of a chat no longer holds: the screen that shows it opens it anew. */
  private again(id: string): void {
    this.open.forget(id);
    this.events.broadcast("run.reload", {}, id);
    // He hears of the end of what he began here, whether or not a screen shows it.
    if (this.working.has(id) && this.store.getSession(id)?.mine) void this.show(id).catch(() => {});
  }

  /** He added or took off a folder: its chats come or go. */
  async refresh(): Promise<void> {
    if (this.here) await this.all();
  }

  private his(rec: any): boolean {
    if (rec.parentID || rec.time.archived || !rec.time.busy) return false;
    return Boolean(rec.time.viewed) || this.working.has(rec.id) || Boolean(this.store.getSession(rec.id)?.mine) || Date.now() - rec.time.updated < UNOPENED;
  }

  /** The row of a chat as OpenCode has it now. False when Stolos has no place for it. */
  private put(rec: any, tell = true): boolean {
    const known = this.store.state.projects.length;
    const project = this.folders.project(rec.location?.directory);
    const before = this.store.getSession(rec.id);
    if (!project) {
      if (before?.inOpenCode) this.gone(rec.id, false);
      return false;
    }
    const t = rec.time, works = this.working.has(rec.id), model = modelKey(rec.model) ?? before?.model ?? this.offer.usual;
    if (t.idle) this.rest.set(rec.id, t.idle);
    if (t.viewed || before?.mine) this.opened.add(rec.id);
    // The same chats as OpenCode marks: over, and not looked at since. After two days that is no news any more.
    const unseen = !works && Boolean(t.idle) && t.idle > (t.viewed ?? 0) && Date.now() - t.idle < LEFT_MS;
    const over = !works && t.idle && Date.now() - t.idle < LEFT_MS && (rec.outcome !== "interrupted" || this.opened.has(rec.id)), end = over ? this.ends(rec) : undefined;
    if (end && end.now === undefined) {
      void end.sure.then(() => this.row(rec.id));
      // Until that is read its row stays as it was: nothing is called done for a moment.
      if (before && tell) return true;
    }
    const left = end && (end.now ?? before?.left);
    const named = rec.title || before?.title === NO_NAME ? "" : before?.title;
    const effort = rec.model ? (rec.model.variant === "default" ? "" : rec.model.variant) : before?.effort;
    const session: SessionRec = {
      id: rec.id, projectId: project.id, fxSessionId: null, engine: "opencode", connection: "opencode", inOpenCode: true, mode: asksFirst(rec.permissions) ? "ask" : "auto",
      title: (unnamed(rec) ? named || chatName(this.words.begun(rec.id)) || chatName(rec.title ?? "") : rec.title) || NO_NAME, createdAt: t.created, updatedAt: Math.max(t.created, t.busy ?? 0, t.idle ?? 0), turns: 1,
      status: this.waits.has(rec.id) ? "attention" : works || this.tops.busy(rec.id) ? "running" : rec.outcome === "failed" && unseen ? "error" : "idle",
      ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(unseen ? { unseen } : {}), ...(left ? { left } : {}), ...(before?.mine ? { mine: true } : {}), ...(project.noProject ? { noProject: true } : {}),
    };
    if (before && JSON.stringify(before) === JSON.stringify(session)) return true;
    this.store.putSession(session);
    if (tell && this.store.state.projects.length !== known) this.events.broadcast("state.changed", {});
    if (tell) this.events.broadcast("session.updated", { session }, rec.id);
    if (tell && this.start.moved()) this.events.broadcast("state.changed", {});
    return true;
  }

  /** `over`: its work has just ended, so a look that was due already would come too early. */
  protected row(id: string, over = false): void {
    if (over) clearTimeout(this.rows.get(id));
    else if (this.rows.has(id)) return;
    this.rows.set(id, setTimeout(() => {
      this.rows.delete(id);
      void (async () => {
        const rec = (await this.service.call("GET", "session/" + id)).data;
        if (rec.parentID) {
          await this.open.crew.moved(rec);
          const top = await this.tops.of(id);
          this.tops.note(top, id);
          return this.row(top);
        }
        if (!this.his(rec)) return;
        if (unnamed(rec)) await this.words.first(id).catch(() => {});
        this.put(rec);
      })().catch(() => {});
    }, 120));
  }

  /** He asks for this one by name, so it is in the list however old it is. A helper's chat is shown with the one it works for. */
  async bring(id: string): Promise<string | null> {
    await this.needed();
    const rec = (await this.service.call("GET", "session/" + encodeURIComponent(id))).data;
    if (rec.parentID) return this.bring(rec.parentID);
    return this.put(rec) ? rec.id : null;
  }

  // ---- what happens ----
  private hear({ type, data: d = {} }: OcEvent): void {
    const id: string = d.sessionID ?? d.form?.sessionID ?? "";
    if (type === "model.updated" || type === "provider.updated") return this.offers();
    if (!id) return;
    if (type.startsWith("session.text.")) {
      const how = type.slice("session.text.".length) as "started" | "delta" | "ended";
      const taken = this.open.get(id)?.words(how, d.assistantMessageID, d.ordinal, d.delta ?? d.text);
      if (!taken && how !== "started") this.open.look(id, d.assistantMessageID, 200);
      return;
    }
    if (type === "session.deleted" || type === "session.archived") return this.gone(id, type === "session.deleted");
    if (type.startsWith("session.revert.")) return this.open.get(id) ? this.again(id) : undefined;
    const end = ENDS[type];
    if (type === "session.execution.started") {
      this.working.add(id);
      if ((this.quiet.get(id) ?? 0) > Date.now()) void this.service.call("POST", "session/" + id + "/interrupt", {}).catch(() => {});
    } else if (end) {
      this.working.delete(id);
      this.waits.over(id);
    } else if (type === "permission.asked" || type === "form.created") void this.tops.of(id).then((top) => this.waits.add(top, id, d.form ? "form" : "permission", d.form ?? d)).catch(() => {});
    else if (type === "permission.replied") this.waits.done(d.requestID, { choice: d.reply, by: "you" });
    else if (type === "form.replied") this.waits.done(d.id, { choice: "reply", text: Object.values(d.answer ?? {}).flat().join(", "), by: "you" });
    else if (type === "form.cancelled") this.waits.done(d.id, { by: "you" });
    else if (type === "session.compaction.ended") this.summing.get(id)?.();
    else if (type === "session.compaction.failed") this.summing.get(id)?.(d.error?.message || "no reason given");
    else if (type === "session.tool.called") this.open.crew.stepped(id, d.input);
    this.open.look(id, d.assistantMessageID, AT_ONCE.has(type) ? 0 : 150);
    if (end) this.open.ended(id, end, d.error?.message);
    if (IN_THE_ROW.test(type)) this.row(id, Boolean(end));
  }

  protected gone(id: string, forGood: boolean): void {
    this.open.forget(id);
    const session = this.store.getSession(id);
    // One he has not begun is not there yet, or not any more.
    if (!session?.inOpenCode || !session.turns) return;
    if (forGood) this.store.removeSession(id);
    else this.store.dropSession(id);
    this.events.broadcast("session.removed", { id }, id);
    if (this.start.moved()) this.events.broadcast("state.changed", {});
  }

  /** Takes its row off the list. The chat stays in OpenCode. */
  drop(id: string): boolean {
    const session = this.store.getSession(id);
    if (!session?.inOpenCode || !session.turns) return false;
    this.gone(id, false);
    return true;
  }

  /** A chat with what it waits for. */
  async show(id: string): Promise<Talk> {
    await this.needed();
    const talk = await this.open.open(id);
    this.waits.show(talk);
    return talk;
  }

  /** It offers other models than before. It says so once for every folder it opens, so a few of these are one. */
  private offers(): void {
    clearTimeout(this.offering);
    this.offer.forget();
    this.offering = setTimeout(() => this.events.broadcast("models.changed", {}), 300);
  }

  /** What the picker offers while OpenCode answers, else null. */
  async models(): Promise<Model[] | null> {
    const list = await this.offer.list(this.start.used().map((u) => u.model));
    return this.here ? list : null;
  }
}
