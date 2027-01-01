// The chats he has in OpenCode, in Stolos too. They live in OpenCode: Stolos lists them, shows them and passes on what he
// says and picks, so the two always hold the same.
import fs from "node:fs";
import { chatName } from "../../../opencode/gui/names.ts";
import { toHelper } from "../../../shared/to-helper.ts";
import { folderGone } from "../run/reason.ts";
import type { RunSearchResult } from "../run-search.ts";
import type { PromptImage, SessionRec } from "../types.ts";
import { ChatList } from "./list.ts";
import { withMode } from "./rules.ts";
import { chatId, modelOf } from "./shapes.ts";
import { oneLine } from "./steps.ts";

const no = (message: string, status = 400) => Object.assign(new Error(message), { status });
/** Summing up a long chat takes its model a while. */
const SUM_MS = 240_000;
/** So long after its helpers were stopped a chat hears of it. */
const QUIET_MS = 5_000;

export class Chats extends ChatList {
  /** A new run goes to OpenCode, unless the models he picked last are another service's. Its window does not have to be
   *  open, nor its server to run: that is started with his first words at the latest. */
  get takesNew(): boolean {
    const picked = this.store.state.settings?.model?.connection;
    return (this.here || this.startable) && (!picked || picked === "opencode");
  }

  /** A run he has not written in yet. OpenCode hears of it with his first words, so it gets no empty chats. */
  blank(projectId: string) {
    const picked = this.start.now();
    const now = Date.now();
    const session = this.store.addSession({
      id: chatId(now), projectId, fxSessionId: null, title: "Untitled run", createdAt: now, updatedAt: now, status: "idle", mode: "auto", turns: 0,
      engine: "opencode", connection: "opencode", inOpenCode: true, mine: true, ...(picked.model ? { model: picked.model } : {}), ...(picked.effort ? { effort: picked.effort } : {}),
    });
    this.events.broadcast("session.created", { session, configOptions: [] }, session.id);
    return { session, configOptions: [] };
  }

  async say(id: string, text: string, images: PromptImage[] = []) {
    await this.needed();
    this.quiet.delete(id);
    const session = { ...this.store.getSession(id)! };
    let to = id, words = text;
    if (!session.turns) await this.begin(session, text);
    else {
      const talk = await this.open.open(id);
      const helper = toHelper([...talk.helpers.values()].filter((h) => h.state === "working"), text);
      if (helper) [to, words] = [helper.helper.id, helper.words];
      if (helper) talk.emit("turn.steered", { text });
    }
    const files = images.map((i, n) => ({ uri: "data:" + i.mimeType + ";base64," + i.data, name: i.name ?? "picture-" + (n + 1) }));
    const sent = this.service.call("POST", "session/" + to + "/prompt", { text: words, ...(files.length ? { files } : {}), delivery: "steer" }, 60_000);
    await (session.turns ? sent : sent.catch((err) => this.notBegun(session, err)));
    return { ok: true };
  }

  private async begin(session: SessionRec, text: string): Promise<void> {
    const folder = this.store.getProject(session.projectId)?.path;
    if (!folder) throw no("Unknown project", 404);
    if (!fs.existsSync(folder)) throw no(folderGone(folder), 409);
    const model = modelOf(session.model, this.offer.effort(session.model, session.effort));
    const permissions = withMode(null, session.mode === "ask");
    await this.service.call("POST", "session", { id: session.id, location: { directory: folder }, ...(model ? { model } : {}), ...(permissions ? { permissions } : {}) });
    const named = this.store.updateSession(session.id, { turns: 1, status: "running", updatedAt: Date.now(), ...(session.titleLocked ? {} : { title: chatName(text) || session.title }) })!;
    this.open.fresh(session.id);
    this.events.broadcast("session.updated", { session: named }, session.id);
    if (session.titleLocked) await this.service.call("PATCH", "session/" + session.id, { title: session.title });
  }

  /** OpenCode did not take his first words: the run is as it was before them, and no empty chat stays there. When it gave no
   *  answer at all it may have them, so then nothing is taken away. */
  private async notBegun(before: SessionRec, err: { status?: number }): Promise<never> {
    if (err.status !== 503) {
      this.open.forget(before.id);
      this.store.putSession(before);
      this.events.broadcast("session.updated", { session: before }, before.id);
      await this.service.call("DELETE", "session/" + before.id).catch(() => {});
    }
    throw err;
  }

  async pick(id: string, choice: { model: string; effort?: string }) {
    const session = this.store.getSession(id)!;
    const effort = this.offer.effort(choice.model, choice.effort);
    const model = modelOf(choice.model, effort);
    if (!model) throw no("Unknown model");
    if (session.turns) {
      await this.needed();
      await this.service.call("POST", "session/" + id + "/model", { model });
    }
    const { effort: _, next: __, provider: ___, ...kept } = session;
    const now = this.store.putSession({ ...kept, engine: "opencode", connection: "opencode", inOpenCode: true, ...(session.turns ? {} : { mine: true }), model: choice.model, ...(effort ? { effort } : {}) });
    this.store.setDefaultModel({ connection: "opencode", model: choice.model, ...(effort ? { effort } : {}) });
    this.start.pick({ model: choice.model, effort });
    this.events.broadcast("session.updated", { session: now }, id);
    return { session: now };
  }

  async answer(id: string, ask: string, choice: string, text?: string) {
    await this.waits.answer(id, ask, choice, text);
    return { ok: true };
  }

  async rename(id: string, title: string) {
    const clean = oneLine(title, 120);
    if (!clean) throw no("Missing title");
    const session = this.store.getSession(id)!;
    if (session.turns) {
      await this.needed();
      await this.service.call("PATCH", "session/" + id, { title: clean });
    }
    const now = this.store.updateSession(id, { title: clean, ...(session.turns ? {} : { titleLocked: true }) })!;
    this.events.broadcast("session.updated", { session: now }, id);
    return { session: now };
  }

  async remove(id: string): Promise<void> {
    await this.needed();
    await this.service.call("DELETE", "session/" + id).catch((e) => {
      if (e.status !== 404) throw e;
    });
    this.gone(id, true);
  }

  /** OpenCode takes the order at once and says later how it went; this waits for that. Why it failed, if it did: the chat
   *  has a line about it too. */
  async compact(id: string): Promise<string | undefined> {
    await this.needed();
    let late: NodeJS.Timeout | undefined;
    const over = new Promise<string | undefined>((done, fail) => {
      this.summing.set(id, done);
      late = setTimeout(() => fail(no("OpenCode has not finished it yet", 504)), SUM_MS);
    });
    try {
      return (await Promise.all([over, this.service.call("POST", "session/" + id + "/compact", {})]))[0];
    } finally {
      clearTimeout(late);
      this.summing.delete(id);
    }
  }

  /** How much it may do without asking. OpenCode keeps that with the chat, so it counts in both windows. */
  async mode(id: string, mode: string) {
    if (mode !== "auto" && mode !== "ask") throw no("A chat in OpenCode works by the rules you have there, or asks first.");
    const session = this.store.getSession(id)!;
    if (session.turns) {
      await this.needed();
      const { permissions } = (await this.service.call("GET", "session/" + id)).data;
      await this.service.call("PATCH", "session/" + id, { permissions: withMode(permissions, mode === "ask") });
    }
    const now = this.store.updateSession(id, { mode })!;
    this.events.broadcast("session.updated", { session: now }, id);
    return { session: now, configOptions: [] };
  }

  /** The places where he said this in his chats there, the newest chat first. None until OpenCode's server answers. */
  async find(query: string, limit: number): Promise<RunSearchResult[]> {
    const chats = this.here && query ? this.store.listSessions().filter((s) => s.inOpenCode && s.turns) : [];
    return this.words.find(query, chats.sort((a, b) => b.updatedAt - a.updatedAt), limit);
  }

  async seen(id: string): Promise<void> {
    const idle = this.rest.get(id);
    if (!idle || !this.here) return;
    await this.service.call("POST", "session/" + id + "/view", { idle });
    this.row(id);
  }
  /** All that still work for this chat. It hears of that, and would go on by itself: it is to rest too. */
  async stopHelpers(id: string): Promise<void> {
    this.quiet.set(id, Date.now() + QUIET_MS);
    await Promise.all(this.tops.crew(id).map((helper) => this.service.call("POST", "session/" + helper + "/interrupt", {})));
  }

  /** As OpenCode's own button: what he has added and it had not taken in yet goes on as his next request. */
  cancel = (id: string) => this.service.call("POST", "session/" + id + "/interrupt?resume=true", {});
  takeBack = (id: string, add: string) => this.service.call("DELETE", "session/" + id + "/inbox/" + encodeURIComponent(add));
}
