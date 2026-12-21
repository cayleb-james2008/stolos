import path from "node:path";
import { Store } from "./store.ts";
import { Engine } from "./engine.ts";
import { createHttpServer } from "./server.ts";
import { captureSessionLessonsSafe } from "./lessons-retro.ts";

const port = Number(process.env.FLEET_IDE_PORT || 4780);
const host = "127.0.0.1";
const here = import.meta.dirname;
const staticDir = process.env.FLEET_IDE_WEB || path.resolve(here, "../../web/dist");

const store = new Store();
store.load();
const engine = new Engine({ store, onSessionEnd: (sessionId) => captureSessionLessonsSafe(store, sessionId) });
const server = createHttpServer({ engine, store, staticDir, port });

server.listen(port, host, () => {
  console.log(`[fleet-ide] listening on http://${host}:${port}`);
  console.log(`[fleet-ide] data dir ${store.dir}`);
  console.log(`[fleet-ide] fx ${engine.fxPath}`);
});

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  console.log(`[fleet-ide] ${signal} — shutting down`);
  try {
    await engine.dispose();
  } catch {
    // ignore
  }
  server.close(() => process.exit(0));
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(0), 1000).unref?.();
}
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
server.on("error", (err: NodeJS.ErrnoException) => {
  console.error("[fleet-ide] server error:", err.message);
  process.exit(1);
});
