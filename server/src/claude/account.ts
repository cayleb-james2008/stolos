// His Claude plan as Stolos sees it: whether Claude Code is signed in, which models it offers and how much is used. All
// of it is asked of Claude Code itself; the sign-in is never read.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { efforts, type Model } from "../model-catalog.ts";
import { claudeHome, findClaude, plainEnv } from "./program.ts";
import { ClaudeWire } from "./wire.ts";

export const NOT_HERE = "Claude Code is not on this computer. Install it, then open a terminal, type claude, press Enter and sign in.";
const NO_PLAN = "Claude Code is signed in without a Claude plan, so its work would be billed by use. Stolos only works on a plan: open a terminal, type claude, press Enter and sign in with one.";
const SIGNED_OUT = "Claude is signed out. Open a terminal, type claude, press Enter and sign in there.";

/** Why this sign-in cannot be used, or null. `account` is what Claude Code says about it when it starts. */
export function notOnPlan(account: any): string | null {
  if (!account || account.tokenSource === "none") return SIGNED_OUT;
  return account.subscriptionType ? null : NO_PLAN;
}

type Usage = { label: string; percent: number; resetsAt: string };
export type ClaudePlan = { state: "ready" | "signed-out" | "error"; missing?: boolean; note?: string; models: Model[]; usage?: Usage[] };
type Known = ClaudePlan & { at: number };

/** How long the numbers of a plan that works count as new. One that does not is looked at each time: he may just have
 *  signed in. */
const FRESH_MS = 5 * 60_000;
/** How long the list of models may wait for the first answer. */
const PATIENCE_MS = 4000;
const WINDOWS = [["five_hour", "5 hours"], ["seven_day", "This week"], ["seven_day_opus", "Opus this week"], ["seven_day_sonnet", "Sonnet this week"]] as const;

/** claude-opus-5-6 is Opus 5.6; null for a name that is not one of Claude's. */
export function spokenId(id: string): string | null {
  const [, family, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?![\d])/.exec(id) ?? [];
  return family ? family[0]!.toUpperCase() + family.slice(1) + " " + major + (minor ? "." + minor : "") : null;
}

/** Claude Code's own name leaves the number out now and then. */
const spoken = (model: any): string => spokenId(String(model.resolvedModel ?? "")) ?? String(model.displayName ?? model.value);

function modelsFrom(list: any): Model[] {
  // "default" is one of the others; what runs on paid extra usage only is left out.
  return (Array.isArray(list) ? list : []).filter((m) => m?.value && m.value !== "default" && !m.overflow).map((m) => ({
    id: String(m.value), name: spoken(m), efforts: efforts(m.supportedEffortLevels),
    context: null, output: null, pictures: true, responses: false, free: false,
  }));
}

function usageFrom(limits: any): Usage[] {
  return WINDOWS.filter(([id]) => typeof limits?.[id]?.utilization === "number")
    .map(([id, label]) => ({ label, percent: limits[id].utilization, resetsAt: String(limits[id].resets_at ?? "") }));
}

export class ClaudeAccount {
  private dir: string;
  private known: Known | null = null;
  private asking: Promise<void> | null = null;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "claude-plan");
  }

  /** Some of the plan was used: the numbers are asked for again at the next look. */
  spent(): void {
    if (this.known) this.known.at = 0;
  }

  async plan(): Promise<ClaudePlan> {
    if (!findClaude()) return { state: "signed-out", missing: true, note: NOT_HERE, models: [] };
    this.known ??= this.saved();
    if (this.known?.state !== "ready" || Date.now() - this.known.at > FRESH_MS) {
      const asking = this.ask();
      if (this.known?.state !== "ready") {
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([asking, new Promise<void>((done) => (timer = setTimeout(done, PATIENCE_MS)))]);
        clearTimeout(timer);
      }
    }
    return this.known ?? { state: "error", note: "Claude Code did not answer. Try again in a moment.", models: [] };
  }

  private ask(): Promise<void> {
    this.asking ??= this.look().then((found) => {
      this.known = { ...found, at: Date.now() };
      if (found.state === "ready") writeFileSync(join(this.dir, "models.json"), JSON.stringify(found.models), { mode: 0o600 });
    }).catch((err) => {
      // An old answer is worth more than none.
      this.known = { ...(this.known?.state === "ready" ? this.known : { state: "error" as const, note: "Claude Code did not start: " + String((err as Error).message), models: [] }), at: Date.now() };
    }).finally(() => (this.asking = null));
    return this.asking;
  }

  /** Starts Claude Code for half a second, sends it no message and asks what it knows. */
  private async look(): Promise<ClaudePlan> {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const wire = new ClaudeWire({
      command: findClaude()!,
      args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources", "", "--strict-mcp-config", "--tools", "", "--no-session-persistence"],
      cwd: this.dir,
      env: { ...plainEnv(), CLAUDE_CONFIG_DIR: this.dir, CLAUDE_SECURESTORAGE_CONFIG_DIR: claudeHome(), DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1" },
    });
    try {
      const { account, models } = await wire.ask({ subtype: "initialize" }, 15_000);
      const why = notOnPlan(account);
      if (why) return { state: "signed-out", note: why, models: [] };
      const use = await wire.ask({ subtype: "get_usage", skip_behaviors: true }, 8000).catch(() => null);
      const usage = usageFrom(use?.rate_limits);
      const full = usage.find((meter) => meter.percent >= 100);
      return { state: "ready", models: modelsFrom(models), ...(usage.length ? { usage } : {}), ...(full ? { note: "The limit for " + full.label.toLowerCase() + " is used up." } : {}) };
    } finally {
      await wire.close();
    }
  }

  /** The models of last time, so that the list is there at once after a start. */
  private saved(): Known | null {
    try {
      return { state: "ready", models: JSON.parse(readFileSync(join(this.dir, "models.json"), "utf8")), at: 0 };
    } catch {
      return null;
    }
  }
}
