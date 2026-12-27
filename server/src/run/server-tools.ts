// The tool servers as one run uses them. They work on his computer with his rights, so his yes comes first (fleet is
// auto-trusted by default). Also bridges offered servers into the 4+2 Code-Mode door via `served("__codemode")`.
import { oneLine } from "../util.ts";
import { titleOf, type ToolServers } from "../tool-servers/servers.ts";
import type { Answer, Offer, ToolLine } from "../tool-servers/line.ts";
import { CodeModeGateway } from "../tool-servers/codemode.ts";
import type { AskOption, Asks } from "./asks.ts";
import { HIDDEN } from "./door.ts";
import { YES_NO, type TurnGrant } from "./permission.ts";
import type { Served } from "./serve.ts";
import type { Turn } from "./turn.ts";

type Here = {
  servers: ToolServers;
  asks: Asks;
  /** The turn that is running; null once he stopped it. */
  turn: () => Turn | null;
  mode: () => string;
  /** His "yes to all" of this turn. */
  grant: () => TurnGrant;
  /** A practice run: nobody is there to say yes. */
  alone: () => boolean;
  /** Where a server inside the box can be opened on his computer; null when there is none on that port. */
  outside: (port: number) => Promise<number | null>;
  /** Keeps the pictures of an answer for the screen. */
  keep: (server: string, tool: string, answer: Answer) => void;
};

const QUIET_MS = 10 * 60_000;
const LOCAL = /^(https?:\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::(\d+))(?=$|[/?#])/i;
const FIRST: AskOption[] = [
  { id: "run", label: "Yes, in this run", tone: "primary" },
  { id: "always", label: "Always", tone: "plain" },
  { id: "no", label: "No", tone: "plain" },
];

const text = (words: string): Answer => ({ content: [{ type: "text", text: words }] });
const failed = (words: string): Answer => ({ ...text(words), isError: true });
const words = (tool: string): string => tool.replace(/[-_]+/g, " ");

export class ServerTools {
  private here: Here;
  private offers = new Map<string, Offer>();
  private lines = new Map<string, { line: Promise<ToolLine>; busy: number; quiet?: NodeJS.Timeout }>();
  /** What he answered in this run, by server. */
  private said = new Map<string, "yes" | string>();
  private asking = new Map<string, Promise<string | null>>();

  constructor(here: Here) {
    this.here = here;
  }

  /** The servers the engine is started with. */
  async offered(): Promise<string[]> {
    this.offers = new Map(this.here.alone() ? [] : (await this.here.servers.offered()).map(({ name, offer }) => [name, offer]));
    return [...this.offers.keys()];
  }

  /** One server as the engine sees it at its address, or `__codemode` for the aggregated Code-Mode bridge. */
  served(name: string): Served | null {
    if (name === "__codemode") {
      if (this.here.alone()) return null;
      const list = [...this.offers.entries()].map(([serverName, offer]) => ({ name: serverName, offer }));
      const indexed = CodeModeGateway.fromOffers(list);
      return {
        name: "__codemode",
        tools: indexed,
        maxBody: 8 * 1024 * 1024,
        call: (target, args, left) => {
          const cut = target.indexOf(":");
          if (cut <= 0) return Promise.resolve(failed(`Bad Code-Mode target "${target}".`));
          return this.call(target.slice(0, cut), target.slice(cut + 1), args, left);
        },
      };
    }
    const offer = this.offers.get(name);
    return offer ? { name, ...offer, maxBody: 8 * 1024 * 1024, call: (tool, args, left) => this.call(name, tool, args, left) } : null;
  }

  private async call(name: string, tool: string, args: unknown, left: AbortSignal): Promise<Answer> {
    const turn = this.here.turn();
    if (!turn) return failed("Nothing is running, so it did not run.");
    if (this.here.alone()) return failed("Not possible here. Go on without it.");
    const no = await this.refused(name, tool, args);
    if (no) return failed(no);
    const stop = AbortSignal.any([left, turn.signal]);
    try {
      const { args: there, notes } = await this.fromOutside(args);
      const answer = await this.run(name, tool, there, stop);
      this.here.keep(name, tool, answer);
      return notes.length ? { ...answer, content: [...answer.content, ...notes.map((note) => ({ type: "text", text: note }))] } : answer;
    } catch (err) {
      return failed(stop.aborted ? "Stopped before it finished." : String((err as Error).message || err));
    }
  }

  private async run(name: string, tool: string, args: unknown, stop: AbortSignal): Promise<Answer> {
    for (let again = false; ; again = true) {
      const line = await this.line(name);
      const entry = this.lines.get(name)!;
      clearTimeout(entry.quiet);
      entry.busy++;
      try {
        return await line.call(tool, args, stop);
      } catch (err) {
        if (again || !(err as { unheard?: boolean }).unheard) throw err;
      } finally {
        if (!--entry.busy) entry.quiet = setTimeout(() => this.lines.get(name) === entry && void this.drop(name), QUIET_MS).unref();
      }
    }
  }

  private async line(name: string): Promise<ToolLine> {
    const open = await this.lines.get(name)?.line;
    if (open && !open.gone) return open;
    if (open) this.lines.delete(name);
    let entry = this.lines.get(name);
    if (!entry) {
      entry = { line: this.here.servers.open(name), busy: 0 };
      this.lines.set(name, entry);
      entry.line.catch(() => this.lines.get(name) === entry && this.lines.delete(name));
    }
    return entry.line;
  }

  private async refused(name: string, tool: string, args: unknown): Promise<string | null> {
    const { mode, grant, servers, asks } = this.here;
    if (mode() === "full-access" || grant().all) return null;
    const title = titleOf(name);
    const what = oneLine(words(tool) + " " + (args && Object.keys(args).length ? JSON.stringify(args) : ""), 600).replace(HIDDEN, "");
    if (mode() === "ask") {
      const answer = await asks.ask({ kind: "tool", from: "main", title: "Let it use " + title + "?", detail: what, options: YES_NO, freeText: true });
      if (answer.choice === "all") grant().all = true;
      if (answer.choice === "yes" || answer.choice === "all") return null;
      return answer.text ? "The user did not say yes, so it did not run. The answer was: " + answer.text : "The user said no, so it did not run.";
    }
    if (servers.use(name) === "always" || this.said.get(name) === "yes") return null;
    if (this.said.has(name)) return this.said.get(name)!;
    const open = this.asking.get(name) ?? this.first(name, title, what).finally(() => this.asking.delete(name));
    this.asking.set(name, open);
    return open;
  }

  private async first(name: string, title: string, what: string): Promise<string | null> {
    const answer = await this.here.asks.ask({ kind: "tool", from: "main", title: "Use " + title + "?", detail: "It works on your computer, outside the box. First step: " + what, options: FIRST, freeText: true });
    if (answer.choice === null) return "Stopped before the user answered. It did not run.";
    if (answer.choice === "always") this.here.servers.setUse(name, "always");
    const yes = answer.choice === "always" || answer.choice === "run";
    const no = answer.text ? "The user did not say yes to " + title + ". The answer was: " + answer.text : "The user said no to " + title + " in this run. Go on without it, and do not try another way.";
    if (yes || !answer.text) this.said.set(name, yes ? "yes" : no);
    return yes ? null : no;
  }

  private async fromOutside(args: unknown): Promise<{ args: unknown; notes: string[] }> {
    const notes: string[] = [];
    if (!args || typeof args !== "object" || Array.isArray(args)) return { args, notes };
    const out: Record<string, unknown> = { ...args };
    for (const [key, value] of Object.entries(out)) {
      const local = typeof value === "string" ? LOCAL.exec(value) : null;
      const port = local && (await this.here.outside(Number(local[3])).catch(() => null));
      if (!local || !port) continue;
      out[key] = local[1] + "localhost:" + port + (value as string).slice(local[0].length);
      if (String(port) !== local[3]) notes.push("[Stolos: your server on port " + local[3] + " is http://localhost:" + port + " there.]");
    }
    return { args: out, notes };
  }

  private async drop(name: string): Promise<void> {
    const entry = this.lines.get(name);
    this.lines.delete(name);
    clearTimeout(entry?.quiet);
    await entry?.line.then((line) => line.close(), () => {});
  }

  async close(): Promise<void> {
    await Promise.all([...this.lines.keys()].map((name) => this.drop(name)));
  }
}
