import type http from "node:http";
import type { Engine } from "./engine.ts";

/** Open the loopback SSE stream: hello frame, Fleet events and keep-alive pings. */
export function openEventStream(engine: Engine, req: http.IncomingMessage, res: http.ServerResponse): void {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  res.write("retry: 1500\n\n");
  res.write("event: hello\ndata: " + JSON.stringify({ at: Date.now() }) + "\n\n");
  const unsub = engine.subscribe((ev) => {
    try {
      res.write("event: fleet\ndata: " + JSON.stringify(ev) + "\n\n");
    } catch {
      // connection closing
    }
  });
  const ping = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      // ignore
    }
  }, 15000);
  ping.unref?.();
  req.on("close", () => {
    clearInterval(ping);
    unsub();
  });
}
