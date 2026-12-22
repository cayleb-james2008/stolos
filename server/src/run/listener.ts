import http from "node:http";
import crypto from "node:crypto";
import { ownTools, type DoorTools } from "./door.ts";
import { serve } from "./serve.ts";

/** The one port fx can reach from inside the box. */
export const INSIDE_PORT = 4199;

export type ModelProxy = (req: http.IncomingMessage, res: http.ServerResponse, at: { connection: string; rest: string; runId: string }) => unknown;
/** The one model service a run may call: the one it uses right now. */
type Connection = () => string | undefined;
type Entry = { runId: string; tools: DoorTools; connection: Connection; header: Buffer };

const digest = (text: string) => crypto.createHash("sha256").update(text).digest();

/** One loopback listener for everything the box may reach: the door and the model service. */
export class Listener {
  private server: http.Server;
  private tokens = new Map<string, Entry>();
  private listening: Promise<number>;
  private proxy: ModelProxy | null;
  port = 0;

  constructor(proxy: ModelProxy | null) {
    this.proxy = proxy;
    this.server = http.createServer((req, res) => {
      void this.handle(req, res).catch(() => res.destroy());
    });
    this.server.requestTimeout = 0;
    this.listening = new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", () => {
        this.port = (this.server.address() as { port: number }).port;
        this.server.unref();
        resolve(this.port);
      });
    });
  }

  ready(): Promise<number> {
    return this.listening;
  }

  /** A fresh token that stands for exactly one process of one run. */
  register(runId: string, tools: DoorTools, connection: Connection): string {
    const token = crypto.randomBytes(24).toString("hex");
    this.tokens.set(token, { runId, tools, connection, header: digest("Bearer " + token) });
    return token;
  }

  forget(token: string): void {
    this.tokens.delete(token);
  }

  close(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  /** The only place a token is checked. */
  private who(authorization: string): Entry | null {
    const given = digest(authorization);
    let found: Entry | null = null;
    for (const entry of this.tokens.values()) if (crypto.timingSafeEqual(given, entry.header)) found = entry;
    return found;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const deny = (status: number) => {
      res.writeHead(status);
      res.end();
    };
    const who = this.who(req.headers.authorization || "");
    const url = req.url || "";
    // /door/RUN has Stolos's own tools, /door/RUN/NAME those of one of his servers.
    const [, run, server] = /^\/door\/([^/]*)(?:\/([A-Za-z0-9_-]+))?$/.exec(url) ?? [];
    if (!who || (url.startsWith("/door/") && run !== who.runId)) return deny(401);
    if (run) {
      const served = server ? who.tools.server?.(server) : ownTools(who.tools);
      return served ? serve(req, res, served) : deny(404);
    }
    const model = /^\/m\/([A-Za-z0-9_-]+)\/v1\/(.*)$/.exec(url);
    if (!model || !this.proxy) return deny(404);
    if (model[1] !== who.connection()) return deny(403);
    await this.proxy(req, res, { connection: model[1], rest: model[2], runId: who.runId });
  }
}
