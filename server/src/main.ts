import path from "node:path";
import { Store } from "./store.ts";
import { Runs } from "./run/runs.ts";
import { Connections } from "./connections.ts";
import { createHttpServer } from "./server.ts";
import { OpenCodeService } from "./opencode/service.ts";
import { APP_VERSION } from "./version.ts";

const port = Number(process.env.FLEET_IDE_PORT || 4780);
const host = "127.0.0.1";
const staticDir = process.env.FLEET_IDE_WEB || path.resolve(import.meta.dirname, "../../web/dist");

const store = new Store();
store.load();
const openCode = new OpenCodeService();
const runs = new Runs({
  store,
  openCode: openCode.wanted ? openCode : null,
  connections: new Connections({ dataDir: store.dir, version: APP_VERSION, keyStore: process.env.FLEET_IDE_KEY_STORE, env: process.env }),
});
const server = createHttpServer({ runs, store, staticDir, port });

// The app answers at once; an open turn from before the restart is recovered in the background and
// messages wait for it (Runs.prompt and Runs.steer await runs.recovered).
server.listen(port, host, () => {
  console.log(`[fleet-ide] listening on http://${host}:${port}`);
  console.log(`[fleet-ide] data dir ${store.dir}`);
  console.log(`[fleet-ide] fx ${runs.fxPath}`);
});

// A slip in one run must not end the work of all the others.
process.on("unhandledRejection", (why) => console.error("[fleet-ide] a failure nobody waited for:", why));

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  console.log(`[fleet-ide] ${signal} — shutting down`);
  try {
    await runs.dispose();
  } catch {
    // ignore
  }
  server.close(() => process.exit(0));
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(0), 1000).unref?.();
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
server.on("error", (err: NodeJS.ErrnoException) => {
  console.error("[fleet-ide] server error:", err.message);
  process.exit(1);
});
