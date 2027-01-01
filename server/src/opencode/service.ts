// His own OpenCode as it runs on this computer: where it answers and how to speak to it. Stolos is one more screen on that
// server and touches its chats in no other way. Its password goes to this computer's own address only, and is never
// logged or shown.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveAdapter } from "../acp/adapters.ts";

export type OcEvent = { type: string; data: any };
export const AWAY = "What runs this chat did not start. Try again in a moment. If it stays like this, open OpenCode once.";
/** What Stolos listens to there. */
const HEARD = [
  "session.created", "session.renamed", "session.viewed", "session.archived", "session.unarchived", "session.deleted", "session.moved", "session.model.selected",
  "session.execution.started", "session.execution.succeeded", "session.execution.failed", "session.execution.interrupted",
  "session.inbox.enqueued", "session.inbox.delivered", "session.inbox.cancelled", "session.step.started", "session.step.ended", "session.step.failed",
  "session.text.started", "session.text.delta", "session.text.ended",
  "session.tool.input.started", "session.tool.called", "session.tool.progress", "session.tool.success", "session.tool.failed", "session.compaction.started", "session.compaction.ended", "session.compaction.failed", "session.permissions",
  "session.revert.staged", "session.revert.cleared", "session.revert.committed", "session.retry.scheduled",
  "permission.asked", "permission.replied", "form.created", "form.replied", "form.cancelled", "model.updated", "provider.updated",
];
const HERE = new Set(["127.0.0.1", "localhost", "[::1]"]);
const failed = (message: string, status: number) => Object.assign(new Error(message), { status });

/** The sentence in an answer that says no. */
function reason(text: string, status: number): string {
  try {
    const said = JSON.parse(text);
    for (const words of [said?.message, said?.data?.message, said?.error?.message]) if (typeof words === "string" && words) return words;
  } catch {
    // no JSON: the number has to do
  }
  return "OpenCode said no (" + status + ")";
}

export class OpenCodeService {
  private env: NodeJS.ProcessEnv;
  private woken = 0;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.env = env;
  }

  /** The file it registers itself in. A Stolos with a data folder of its own is a trial: it leaves his chats alone unless told. */
  private get file(): string | null {
    const set = this.env.STOLOS_OPENCODE_SERVICE;
    if (set) return set === "off" ? null : set;
    if (this.env.FLEET_IDE_DATA) return null;
    return path.join(this.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state"), "opencode", "service.json");
  }

  get wanted(): boolean {
    return this.file !== null;
  }

  private at(): { url: string; login: string } | null {
    if (!this.file) return null;
    try {
      const said = JSON.parse(fs.readFileSync(this.file, "utf8"));
      const url = new URL(said.url);
      if (url.protocol !== "http:" || !HERE.has(url.hostname)) return null;
      return { url: url.origin, login: "Basic " + Buffer.from("opencode:" + (said.password ?? "")).toString("base64") };
    } catch {
      return null;
    }
  }

  private async ask(where: string, init: RequestInit): Promise<Response> {
    const at = this.at();
    if (!at) throw failed(AWAY, 503);
    try {
      return await fetch(at.url + "/api/" + where, { ...init, headers: { ...init.headers, authorization: at.login } });
    } catch (err) {
      throw failed((err as Error).name === "TimeoutError" ? "OpenCode took too long to answer." : AWAY, 503);
    }
  }

  async call<T = any>(method: string, where: string, body?: unknown, ms = 20_000): Promise<T> {
    const sent = body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } };
    const res = await this.ask(where, { method, signal: AbortSignal.timeout(ms), ...sent });
    const text = await res.text();
    if (!res.ok) throw failed(reason(text, res.status), res.status === 401 ? 503 : res.status);
    return (text ? JSON.parse(text) : null) as T;
  }

  /** What happens in its chats, as it happens. Ends when the line breaks. */
  async *events(signal: AbortSignal): AsyncGenerator<OcEvent> {
    const res = await this.ask("event?" + HEARD.map((t) => "types=" + encodeURIComponent(t)).join("&"), { signal });
    if (!res.ok || !res.body) throw failed(reason(await res.text(), res.status), 503);
    const decoder = new TextDecoder();
    let rest = "";
    for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
      const frames = (rest + decoder.decode(bytes, { stream: true })).split(/\r?\n\r?\n/);
      rest = frames.pop()!;
      for (const frame of frames) {
        const data = frame.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("\n");
        if (data.trim()) yield JSON.parse(data) as OcEvent;
      }
    }
  }

  /** Its program is on this computer. */
  get installed(): boolean {
    return Boolean(this.file && resolveAdapter("opencode", { env: this.env }));
  }

  /** Starts OpenCode's own background server with its own command, at most once in ten seconds. That command looks for a running
   *  one first. Through his login shell, so the work in it finds the same programs as when he opens OpenCode himself, and
   *  outside Stolos's service, where it would end with every restart of Stolos. False when there is nothing to start. */
  wake(): boolean {
    if (!this.file) return false;
    if (Date.now() - this.woken < 10_000) return true;
    const found = resolveAdapter("opencode", { env: this.env });
    if (!found) return false;
    this.woken = Date.now();
    const command = "'" + found.command.replaceAll("'", "'\\''") + "' service start";
    const start = (words: string) => spawn(this.env.SHELL || "/bin/sh", ["-lc", words], { stdio: "ignore", detached: true, env: this.env, cwd: os.homedir() }).on("error", () => {});
    const apart = start("systemd-run --user --scope --quiet --collect " + command);
    apart.on("exit", (code) => code && start(command).unref());
    apart.unref();
    return true;
  }
}