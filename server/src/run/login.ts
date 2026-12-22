// The box cannot save a refreshed ChatGPT login, so it is refreshed out here before fx needs it.
import { execFile } from "node:child_process";
import fs from "node:fs";

export const SIGNED_OUT = "Your ChatGPT sign-in ran out. Sign in again in Settings.";
const SOON_MS = 6 * 3600_000;

/** Only the expiry time is taken from the file; nothing else of it is kept, logged or passed on. */
function expiresAt(file: string): number | null {
  try {
    const found = /"expires_at_ms"\s*:\s*(\d+)/.exec(fs.readFileSync(file, "utf8"));
    return found ? Number(found[1]) : null;
  } catch {
    return null;
  }
}

/** fx renews the login while reading his plan's limits; no model is called and the output is thrown away. */
const askFx = (fxPath: string): Promise<void> =>
  new Promise((done) => {
    execFile(fxPath, ["usage", "--json", "--period", "today"], { env: { ...process.env, FX_PROVIDER: "codex" }, timeout: 30_000 }, () => done());
  });

/** Throws when the login has run out and fx could not renew it. \`force\`: fx just said it ran out. */
export async function freshLogin(file: string, fxPath: string, force = false): Promise<void> {
  const before = expiresAt(file);
  if (!force && (before === null || before > Date.now() + SOON_MS)) return;
  await askFx(fxPath);
  const after = expiresAt(file);
  if (after !== null && after <= Date.now()) throw new Error(SIGNED_OUT);
}

/** Whether what fx said means the login, not the work, was the problem. */
export const loginRanOut = (said: string): boolean => /HTTP 401|sign(ed)?[- ]?in\b|log[- ]?in\b|refresh token|token (has )?expired|credential/i.test(said);
