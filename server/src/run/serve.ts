// What the box reaches at an address of the listener, in the protocol both engines speak to tools (MCP).
import type http from "node:http";

export type Served = {
  name: string;
  tools: unknown[];
  instructions?: string;
  maxBody?: number;
  /** `left` fires when nobody waits for the answer any more. */
  call(tool: string, args: any, left: AbortSignal): Promise<{ content: unknown[]; isError?: boolean }>;
};

const MAX_BODY = 256 * 1024;
const PING_MS = 15_000;

/** One request. The caller has already checked the token. */
export async function serve(req: http.IncomingMessage, res: http.ServerResponse, { name, tools, instructions, maxBody = MAX_BODY, call }: Served): Promise<void> {
  const reply = (status: number, body?: unknown) => {
    res.writeHead(status, body ? { "content-type": "application/json" } : {});
    res.end(body ? JSON.stringify(body) : undefined);
  };
  if (req.method !== "POST") return reply(405);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBody) return reply(413);
    chunks.push(chunk as Buffer);
  }
  let msg: any;
  try {
    msg = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return reply(400);
  }
  if (msg?.id === undefined) return reply(202);
  const result = (value: unknown) => ({ jsonrpc: "2.0", id: msg.id, result: value });
  switch (msg.method) {
    case "initialize":
      return reply(200, result({ protocolVersion: msg.params?.protocolVersion || "2025-03-26", capabilities: { tools: {} }, serverInfo: { name, version: "1" }, ...(instructions ? { instructions } : {}) }));
    case "ping":
      return reply(200, result({}));
    case "tools/list":
      return reply(200, result({ tools }));
    case "tools/call": {
      const left = new AbortController();
      res.on("close", () => !res.writableFinished && left.abort());
      // He may take an hour to answer, so keep the connection visibly alive.
      const stream = String(req.headers.accept || "").includes("text/event-stream");
      let ping: NodeJS.Timeout | null = null;
      if (stream) {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        res.write(": waiting\n\n");
        ping = setInterval(() => res.write(": waiting\n\n"), PING_MS);
        ping.unref();
      }
      try {
        const body = result(await call(String(msg.params?.name), msg.params?.arguments, left.signal));
        if (stream) res.end("event: message\ndata: " + JSON.stringify(body) + "\n\n");
        else reply(200, body);
      } finally {
        if (ping) clearInterval(ping);
      }
      return;
    }
    default:
      return reply(200, { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Unknown method" } });
  }
}
