import type http from "node:http";
import type { FleetEvent } from "./types.ts";

/** Maximum bytes a single SSE client may have queued in its response buffer before it is dropped. */
export const MAX_SSE_BUFFERED_BYTES = 1_000_000;

/** Open the loopback SSE stream: hello frame, Fleet events and keep-alive pings. */
export function openEventStream(engine: { subscribe(fn: (ev: FleetEvent) => void): () => void }, req: http.IncomingMessage, res: http.ServerResponse): void {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  let closed = false;
  let unsub: () => void = () => {};
  let ping: NodeJS.Timeout | null = null;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (ping) {
      clearInterval(ping);
      ping = null;
    }
    unsub();
  };

  // Stop a client whose socket is not draining. EventSource sees the connection error, shows the
  // disconnected banner, retries automatically, and resyncs state on the next `hello` frame.
  const dropSlowClient = () => {
    if (closed) return;
    cleanup();
    const socket = req.socket;
    try {
      res.destroy();
    } catch {
      // connection already closing
    }
    try {
      socket?.destroy();
    } catch {
      // connection already closing
    }
  };

  const send = (frame: string): boolean => {
    if (closed || res.destroyed || res.writableEnded) {
      cleanup();
      return false;
    }
    const bytes = Buffer.byteLength(frame);
    if (res.writableLength + bytes > MAX_SSE_BUFFERED_BYTES) {
      dropSlowClient();
      return false;
    }
    try {
      res.write(frame);
      return !closed;
    } catch {
      cleanup();
      return false;
    }
  };

  req.on("close", cleanup);
  res.on("close", cleanup);
  res.on("error", cleanup);

  send("retry: 1500\n\n");
  send("event: hello\ndata: " + JSON.stringify({ at: Date.now() }) + "\n\n");

  if (!closed) {
    unsub = engine.subscribe((ev) => {
      if (closed) return;
      send("event: fleet\ndata: " + JSON.stringify(ev) + "\n\n");
    });
  }

  ping = setInterval(() => {
    if (closed) return;
    send(": ping\n\n");
  }, 15000);
  ping.unref?.();
}
