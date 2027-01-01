// The chats he has in OpenCode, in Stolos too. They live in OpenCode: Stolos lists them, shows them and passes on what he
// says and picks, so the two always hold the same.
import { toHelper } from "../../../shared/to-helper.ts";
import type { PromptImage, SessionRec } from "../types.ts";
import { ChatList } from "./list.ts";
import { chatId, modelOf } from "./shapes.ts";
import { oneLine } from "./steps.ts";

const no = (message: string, status = 400) => Object.assign(new Error(message), { status });

export class Chats extends ChatList {
  /** A new run goes to OpenCode, unless the models he picked last are another service's. */
  get takesNew(): boolean {
    const picked = this.store.state.settings?.model?.connection;
    return this.here && (!picked || picked === "opencode");
  }

  /** A run he has not written in yet. OpenCode hears of it with his first words, so it gets no empty chats. */
  blank(projectId: string) {
    const picked: { model?: string; effort?: string } = this.used()[0] ?? this.store.state.settings?.model ?? { model: this.offer.usual };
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
    const session = this.store.getSession(id)!;
    let to = id, words = text;
    if (!session.turns) await this.begin(session, text);
    else {
      const talk = await this.open.open(id);
      const helper = toHelper([...talk.helpers.values()].filter((h) => h.state === "working"), text);
      if (helper) [to, words] = [helper.helper.id, helper.words];
      if (helper) talk.emit("turn.steered", { text });
    }
    const files = images.map((i, n) => ({ uri: "data:" + i.mimeType + ";base64," + i.data, name: i.name ?? "picture-" + (n + 1) }));
    await this.service.call("POST", "session/" + to + "/prompt", { text: words, ...(files.length ? { files } : {}), delivery: "steer" }, 60_000);
    return { ok: true };
  }

  private async begin(session: SessionRec, text: string): Promise<void> {
    const folder = this.store.getProject(session.projectId)?.path;
    if (!folder) throw no("Unknown project", 404);
    const model = modelOf(session.model, this.offer.effort(session.model, session.effort));
    await this.service.call("POST", "session", { id: session.id, location: { directory: folder }, ...(model ? { model } : {}) });
    const named = this.store.updateSession(session.id, { turns: 1, status: "running", updatedAt: Date.now(), ...(session.titleLocked ? {} : { title: oneLine(text, 60) || session.title }) })!;
    this.open.fresh(session.id);
    this.events.broadcast("session.updated", { session: named }, session.id);
    if (session.titleLocked) await this.service.call("PATCH", "session/" + session.id, { title: session.title });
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

  async seen(id: string): Promise<void> {
    const idle = this.rest.get(id);
    if (!idle || !this.here) return;
    await this.service.call("POST", "session/" + id + "/view", { idle });
    this.row(id);
  }
  cancel = (id: string) => this.service.call("POST", "session/" + id + "/interrupt", {});
  compact = (id: string) => this.service.call("POST", "session/" + id + "/compact", {}, 120_000);
  takeBack = (id: string, add: string) => this.service.call("DELETE", "session/" + id + "/inbox/" + encodeURIComponent(add));
}
