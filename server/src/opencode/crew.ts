// The helpers of a chat in OpenCode. Each has a chat of its own, and a row in Stolos that says what it does.
import { doing } from "../../../opencode/gui/parse.ts";
import { clip, lineOf, stepsOf } from "./steps.ts";
import type { Talk } from "./talk.ts";
import type { Helper } from "./shapes.ts";
import type { OpenCodeService } from "./service.ts";

export class Crew {
  private service: OpenCodeService;
  private works: (id: string) => boolean;
  private talk: (id: string) => Talk | undefined;
  /** A helper's chat, and the chat it belongs to. */
  private parents = new Map<string, string>();
  private doing = new Map<string, { line: string; steps: number }>();

  constructor(service: OpenCodeService, given: { works: (id: string) => boolean; talk: (id: string) => Talk | undefined }) {
    this.service = service;
    this.works = given.works;
    this.talk = given.talk;
  }

  /** The chats this one sent out, newest first. */
  async of(id: string): Promise<any[]> {
    const r = await this.service.call("GET", "session?order=desc&limit=100&parentID=" + id);
    for (const c of r.data) this.parents.set(c.id, id);
    return r.data;
  }

  /** `report`: with the words it came back with. */
  async row(c: any, report: boolean): Promise<Helper> {
    // Sent out this moment, it has not got to work yet.
    const works = this.works(c.id) || (!c.time.busy && !c.outcome && Date.now() - c.time.created < 30_000);
    const now = works ? this.doing.get(c.id) ?? (await this.atWork(c.id).catch(() => undefined)) : this.doing.get(c.id);
    const words = !works && report ? await this.lastWords(c.id).catch(() => "") : "";
    return {
      id: c.id, name: c.title || "Helper", role: String(c.agent ?? "helper"), task: "", startedAt: c.time.created, steps: now?.steps ?? 0, background: true, stops: true,
      state: works ? "working" : c.outcome === "failed" ? "failed" : c.outcome === "succeeded" ? "done" : "stopped",
      ...(works ? (now ? { doing: now.line } : {}) : { endedAt: c.time.idle ?? c.time.updated }), ...(words ? { report: words } : {}), ...(c.model?.id ? { ran: c.model.id } : {}),
    };
  }

  private async last(id: string): Promise<any[]> {
    return (await this.service.call("GET", "session/" + id + "/message?order=desc&limit=8")).data;
  }
  /** What one does that was at work before anyone looked. */
  private async atWork(id: string): Promise<{ line: string; steps: number }> {
    const now = { line: doing(await this.last(id)), steps: 0 };
    this.doing.set(id, now);
    return now;
  }
  private async lastWords(id: string): Promise<string> {
    for (const m of await this.last(id)) {
      const text = m.type === "assistant" ? (m.content ?? []).findLast((p: any) => p.type === "text" && p.text?.trim()) : null;
      if (text) return clip(text.text, 3_000);
    }
    return "";
  }

  /** Something happened in a helper's chat. */
  async moved(child: any): Promise<void> {
    const talk = child?.parentID ? this.talk(child.parentID) : undefined;
    if (!talk) return;
    this.parents.set(child.id, child.parentID);
    talk.helper(await this.row(child, true));
  }
  stepped(id: string, input: any): void {
    const talk = this.talk(this.parents.get(id) ?? "");
    const known = talk?.helpers.get(id);
    if (!talk || !known || known.state !== "working") return;
    const inner = typeof input?.code === "string" ? /tools\.([\w.]+)\(/.exec(input.code)?.[1] : "";
    const name = input?.command ? "shell" : inner || (input?.path ? "read" : "execute");
    const said = inner === "shell" ? { command: /command:\s*["'`]([^"'`]{3,})/.exec(input.code)?.[1] } : input;
    const line = doing([{ type: "assistant", content: [{ type: "tool", name, state: { input: said } }] }]);
    const now = { line, steps: (this.doing.get(id)?.steps ?? 0) + 1 };
    this.doing.set(id, now);
    talk.helper({ ...known, doing: now.line, steps: now.steps });
  }

  /** Stops this one. The others and the chat they work for go on, and that one hears of it. */
  async stop(id: string, helper: string): Promise<void> {
    if (!this.talk(id)?.helpers.has(helper)) throw Object.assign(new Error("This helper is not at work here"), { status: 404 });
    await this.service.call("POST", "session/" + helper + "/interrupt", {});
  }

  /** A helper's own steps, in words. */
  async steps(id: string, name: string): Promise<{ steps: { tool: string; text: string }[] }> {
    const helper = [...(this.talk(id)?.helpers.values() ?? [])].findLast((h) => h.name === name || h.id === name);
    if (!helper) return { steps: [] };
    const r = await this.service.call("GET", "session/" + helper.id + "/message?order=desc&limit=100");
    const tools = r.data.reverse().flatMap((m: any) => (m.content ?? []).filter((p: any) => p.type === "tool").flatMap(stepsOf));
    return { steps: tools.slice(-200).map((t: any) => ({ tool: t.name, text: lineOf(t, t.status === "in_progress") })) };
  }
}
