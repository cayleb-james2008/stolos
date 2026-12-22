// Notes the time while a turn works, so after a kill the app can tell his own edits from the agent's.
import fs from "node:fs";
import path from "node:path";

const PERIOD_MS = 1500;
const FILE = "alive";

/** Notes the time now and every few seconds until the returned function is called. */
export function beat(dataDir: string): () => void {
  const file = path.resolve(dataDir, FILE);
  const note = () => {
    try {
      fs.writeFileSync(file, String(Date.now()), { mode: 0o600 });
    } catch {
      // a full disk must not stop the work
    }
  };
  note();
  const timer = setInterval(note, PERIOD_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}

/** The last time the app was known to be alive, or null when it never noted one. */
export function lastBeat(dataDir: string): number | null {
  try {
    const at = Number(fs.readFileSync(path.resolve(dataDir, FILE), "utf8"));
    return Number.isFinite(at) && at > 0 ? at : null;
  } catch {
    return null;
  }
}
