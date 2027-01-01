import fs from "node:fs";
import type { Store } from "../store.ts";
import { oneLine } from "../util.ts";
import { brokenSkillLinksNotice, parseSkillDiscoveryWarning } from "../skill-warnings.ts";
import { loadSeenSkillLinks, saveSeenSkillLinks } from "../store-skill-warnings.ts";
import type { Cards, CardChange } from "./cards.ts";
import type { Refusal } from "./delivery.ts";
import type { HelperStep } from "./helpers.ts";

export type UpdateOptions = {
  store: Store;
  sessionId: string;
  emit: (type: string, data: Record<string, unknown>) => void;
  cards: () => Cards;
  onCard: (change: CardChange) => void;
  onConfig: (options: any[]) => void;
  onRefused: (no: Refusal) => void;
  onHelperStep: (helper: string, step: HelperStep) => void;
  onHelperModel: (helper: string, model: string) => void;
  /** What he typed for the turn that runs now. */
  said: () => string;
};

/** fx's own wall of words when a model service says no; only the service's sentence is for him. */
const REFUSED = /^API (?:request failed|access denied)(?: · HTTP (\d{3}))? · (?:([\w.-]+): )?([\s\S]+)$/;
const NO_KEY = /^configured provider authentication failed\b/;

function refusal(text: string): Refusal | null {
  if (NO_KEY.test(text)) return { line: "This model service did not accept the key. Look at it in Settings.", limit: false, words: false };
  const [, status = "", kind, line] = REFUSED.exec(text) ?? [];
  // The connection to the service failed when the no is Stolos' own.
  return line ? { line: line.trim(), limit: /^4(02|29)$/.test(status), words: /^4(00|13|22)$/.test(status) && kind !== "stolos" } : null;
}

/** One is how the other starts; marks, capitals and the `$name` of a called skill aside. */
function sameStart(a: string, b: string): boolean {
  const [x, y] = [a, b].map((s) => s.replace(/^[$/][\w-]+\s+/, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""));
  return x.startsWith(y) || y.startsWith(x);
}

const PLAN_STATE: Record<string, string> = { completed: "done", in_progress: "doing" };

/** The engine's session updates, turned into Stolos events. fx sends them; claude/stream.ts makes the same ones. */
export class Updates {
  private opts: UpdateOptions;
  private unknown = new Set<string>();

  constructor(opts: UpdateOptions) {
    this.opts = opts;
  }

  handle(u: any): void {
    const { emit, store, sessionId } = this.opts;
    const kind = String(u.sessionUpdate || "");
    const text = u.content?.type === "text" ? String(u.content.text ?? "") : "";
    switch (kind) {
      case "agent_message_chunk": {
        const no = refusal(text.trim());
        if (no) return this.opts.onRefused(no);
        if (text && !this.skillWarning(text)) emit("message.delta", { messageId: String(u.messageId || ""), role: "agent", text });
        return;
      }
      case "refused":
        return this.opts.onRefused({ line: String(u.text), limit: u.limit === true, words: false });
      case "helper_model":
        return this.opts.onHelperModel(String(u.agent), String(u.model));
      case "helper_step":
        return this.opts.onHelperStep(String(u.agent), { tool: String(u.tool), text: String(u.text) });
      case "agent_thought_chunk":
        if (text) emit("thought.delta", { messageId: String(u.messageId || ""), role: "thought", text });
        return;
      case "user_message_chunk":
        if (text) emit("message.delta", { messageId: String(u.messageId || "user"), role: "user", text });
        return;
      case "tool_call":
      case "tool_call_update": {
        const change = this.opts.cards().merge(u);
        if (!change) return;
        emit(change.first ? "tool.call" : "tool.update", { tool: change.tool });
        this.opts.onCard(change);
        return;
      }
      case "session_info_update":
        return this.titled(oneLine(String(u.title ?? ""), 60));
      case "available_commands_update":
        return emit("commands", { commands: Array.isArray(u.availableCommands) ? u.availableCommands : [] });
      case "usage_update":
        return emit("usage", { used: u.used ?? null, size: u.size ?? null });
      case "config_option_update":
        if (Array.isArray(u.configOptions)) this.opts.onConfig(u.configOptions);
        return;
      case "current_mode_update":
        return; // the mode is Stolos' own setting
      case "plan":
        return emit("plan", {
          steps: (Array.isArray(u.entries) ? u.entries : []).map((e: any) => ({ text: String(e?.content ?? ""), state: PLAN_STATE[e?.status] ?? "todo" })),
        });
      case "notice": {
        const note = String(u.text ?? u.message ?? "");
        if (note && !this.skillWarning(note)) emit("notice", { text: note, tone: u.tone || "info", ...(u.summed ? { summed: true } : {}) });
        return;
      }
      default: {
        const name = oneLine(kind, 120) || "(missing)";
        if (this.unknown.has(name)) return;
        this.unknown.add(name);
        emit("notice", { text: `Unknown ACP session/update variant "${name}" was ignored.`, tone: "warn" });
      }
    }
  }

  /** fx names a run when its first turn ends. With some model services that is only how the request starts, which the
   *  run is called already. */
  private titled(title: string): void {
    const { store, sessionId, emit, said } = this.opts;
    const rec = store.getSession(sessionId);
    if (!rec || rec.titleLocked || /^untitled session$/i.test(title) || sameStart(title, rec.title) || sameStart(title, said())) return;
    emit("session.updated", { session: store.updateSession(sessionId, { title }) });
  }

  /** True when the text is only fx's wall about broken skill links, which gets one plain line, once. */
  private skillWarning(text: string): boolean {
    const warning = parseSkillDiscoveryWarning(text);
    if (!warning?.brokenLinks.length) return false;
    const seen = loadSeenSkillLinks(this.opts.store.dir);
    // A link that works on his computer is not his to repair.
    const fresh = warning.brokenLinks.filter((p) => !seen.has(p) && !fs.existsSync(p));
    if (fresh.length) {
      for (const p of fresh) seen.add(p);
      saveSeenSkillLinks(this.opts.store.dir, seen);
      this.opts.emit("notice", { text: brokenSkillLinksNotice(fresh), tone: "warn" });
    }
    return !warning.hasRealErrors;
  }
}
