// All his tool servers: what each one offers, auto-trust for `fleet`, and Code-Mode token savings stats.
import fs from "node:fs";
import path from "node:path";
import type { Store } from "../store.ts";
import type { ToolUse } from "../types.ts";
import { sha256, writePrivateFileSync } from "../util.ts";
import { CORE_DOOR_TOOLS } from "../run/door.ts";
import { foundServers, type Found } from "./found.ts";
import { connect, type Offer, type Spec, type ToolLine } from "./line.ts";
import { schemaTokenStats, type SchemaTokenStats } from "./codemode.ts";

export type ServerInfo = { name: string; title: string; use: ToolUse; tools: number | null; note?: string };

/** A run does not wait longer than this for one that was never asked before. */
const FIRST_MS = 4000;

/** Trusted first-party local servers that default to `always` unless the user switches them to `ask`/`off`. */
const AUTO_TRUSTED = new Set(["fleet"]);

/** `chrome-devtools` as he would write it. */
export const titleOf = (name: string): string =>
  (name[0]!.toUpperCase() + name.slice(1)).replace(/[-_]+/g, " ").replace(/\bdevtools\b/i, "DevTools");

export class ToolServers {
  private store: Store;
  private file: string;
  private found: () => Found[];
  private offers: Record<string, { of: string; offer: Offer }> = {};
  /** Why one did not answer when it was asked last. */
  private silent = new Map<string, string>();
  private asking = new Map<string, Promise<void>>();

  constructor(store: Store, found: () => Found[] = () => foundServers(undefined, { stolosDir: store.dir })) {
    this.store = store;
    this.found = found;
    this.file = path.join(store.dir, "tool-servers.json");
    try {
      this.offers = JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch {
      // none known yet
    }
  }

  use(name: string): ToolUse {
    return this.store.toolUse(name) ?? (AUTO_TRUSTED.has(name) ? "always" : "ask");
  }

  /** What a run is told about: every server he has not switched off and that is known to work. */
  async offered(): Promise<{ name: string; offer: Offer }[]> {
    const on = this.found().flatMap((server) => ("spec" in server && this.use(server.name) !== "off" ? [server] : []));
    const unknown = on.filter((server) => !this.offerOf(server));
    const asked = unknown.map((server) => ({ first: !this.silent.has(server.name), job: this.ask(server) }));
    const first = Promise.all(asked.filter((one) => one.first).map((one) => one.job));
    await Promise.race([first, new Promise((done) => setTimeout(done, FIRST_MS).unref())]);
    return on.flatMap((server) => {
      const offer = this.offerOf(server);
      return offer?.tools.length ? [{ name: server.name, offer }] : [];
    });
  }

  /** The servers already known to work, without asking any of them (used by the picker and token stats). */
  cached(): { name: string; offer: Offer }[] {
    const on = this.found().flatMap((server) => ("spec" in server && this.use(server.name) !== "off" ? [server] : []));
    return on.flatMap((server) => {
      const offer = this.offerOf(server);
      return offer?.tools.length ? [{ name: server.name, offer }] : [];
    });
  }

  /** Live Code-Mode schema token savings stats across all cached active servers. */
  tokenStats(): SchemaTokenStats {
    const enabled = this.store.state.settings?.codeMode !== false;
    return schemaTokenStats(this.cached(), CORE_DOOR_TOOLS, enabled);
  }

  /** For the settings. `look` asks each one again. */
  async list(look: boolean): Promise<ServerInfo[]> {
    const all = this.found();
    if (look) await Promise.all(all.map((server) => "spec" in server && this.ask(server)));
    return all.map((server) => {
      const offer = "spec" in server ? this.offerOf(server) : undefined;
      const note = "why" in server ? server.why : this.silent.get(server.name);
      return { name: server.name, title: titleOf(server.name), use: this.use(server.name), tools: offer?.tools.length ?? null, ...(note ? { note } : {}) };
    });
  }

  setUse(name: string, use: ToolUse): boolean {
    if (!this.found().some((server) => server.name === name)) return false;
    this.store.setToolUse(name, use);
    return true;
  }

  /** A line to one of them, for a run that needs it now. */
  async open(name: string): Promise<ToolLine> {
    const server = this.found().find((one) => one.name === name);
    if (!server) throw new Error("There is no tool server " + name + " any more");
    if ("why" in server) throw new Error(server.why);
    const line = await connect(name, server.spec);
    this.learn(server, line.offer);
    return line;
  }

  private offerOf(server: { name: string; spec: Spec }): Offer | undefined {
    const known = this.offers[server.name];
    return known?.of === keyOf(server.spec) ? known.offer : undefined;
  }

  private ask(server: { name: string; spec: Spec }): Promise<void> {
    let job = this.asking.get(server.name);
    if (!job) {
      job = connect(server.name, server.spec)
        .then(
          (line) => {
            this.learn(server, line.offer);
            return line.close();
          },
          (err: Error) => void this.silent.set(server.name, err.message),
        )
        .finally(() => this.asking.delete(server.name));
      this.asking.set(server.name, job);
    }
    return job;
  }

  /** Kept on disk, so that the next start of a run need not start the server only to read its list. */
  private learn({ name, spec }: { name: string; spec: Spec }, offer: Offer): void {
    this.silent.delete(name);
    const known = { of: keyOf(spec), offer };
    if (JSON.stringify(this.offers[name]) === JSON.stringify(known)) return;
    this.offers[name] = known;
    try {
      writePrivateFileSync(this.file, JSON.stringify(this.offers));
    } catch {
      // asked again after the next start
    }
  }
}

/** The settings of a server may hold a key, so only their mark is kept. */
const keyOf = (spec: Spec): string => sha256(JSON.stringify(spec)).slice(0, 16);
