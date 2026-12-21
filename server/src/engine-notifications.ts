import type { NotificationCtx, Runtime } from "./engine-types.ts";
import { scanAgentContract } from "./done-contract.ts";
import { oneLine } from "./util.ts";
import { brokenSkillLinksNotice, parseSkillDiscoveryWarning } from "./skill-warnings.ts";
import { loadSeenSkillLinks, saveSeenSkillLinks } from "./store-skill-warnings.ts";

export function handleNotification(ctx: NotificationCtx, rt: Runtime, method: string, params: any): void {
  if (rt.detaching) return;
  if (method !== "session/update") return;
  const u = params?.update;
  if (!u || typeof u !== "object") return;
  const su = String(u.sessionUpdate || "");
  switch (su) {
    case "agent_message_chunk":
    case "agent_thought_chunk": {
      const text = u.content && u.content.type === "text" ? String(u.content.text ?? "") : "";
      if (!text) return;
      const messageId = String(u.messageId || "");
      if (su === "agent_message_chunk") {
        const skillWarning = parseSkillDiscoveryWarning(text);
        if (skillWarning) {
          if (skillWarning.brokenLinks.length > 0) {
            const seen = loadSeenSkillLinks(ctx.store.dir);
            const fresh = skillWarning.brokenLinks.filter((p) => !seen.has(p));
            if (fresh.length > 0) {
              for (const p of fresh) seen.add(p);
              saveSeenSkillLinks(ctx.store.dir, seen);
              ctx.emit(rt.sessionId, "notice", { text: brokenSkillLinksNotice(fresh), tone: "warn" });
            }
          }
          // Hide only the broken-link diagnostic wall; real loading errors stay visible.
          if (!skillWarning.hasRealErrors) return;
        }
      }
      ctx.emit(rt.sessionId, "message.delta", {
        messageId,
        role: su === "agent_message_chunk" ? "agent" : "thought",
        text,
      });
      if (su === "agent_message_chunk" && rt.turn) {
        rt.turn.assistantText = ((rt.turn.assistantText || "") + text).slice(-16000);
        const scan = scanAgentContract(rt.turn, messageId, text);
        if (scan.contract) {
          ctx.emit(rt.sessionId, "done_contract", { turnId: rt.turn.id, done_contract: scan.contract });
        }
      }
      return;
    }
    case "user_message_chunk": {
      const text = u.content && u.content.type === "text" ? String(u.content.text ?? "") : "";
      if (!text) return;
      ctx.emit(rt.sessionId, "message.delta", { messageId: String(u.messageId || "user"), role: "user", text });
      return;
    }
    case "tool_call":
    case "tool_call_update":
      ctx.onToolUpdate(rt, u, su === "tool_call");
      return;
    case "session_info_update": {
      const rec = ctx.store.getSession(rt.sessionId);
      if (!rec || rec.titleLocked) return;
      const title = typeof u.title === "string" && u.title.trim() ? u.title.trim() : rec.title;
      if (title === rec.title) return;
      const updated = ctx.store.updateSession(rt.sessionId, { title, updatedAt: Date.now() })!;
      ctx.emit(rt.sessionId, "session.info", { title: updated.title, updatedAt: updated.updatedAt });
      ctx.emit(rt.sessionId, "session.updated", { session: updated });
      return;
    }
    case "available_commands_update": {
      rt.commands = Array.isArray(u.availableCommands) ? u.availableCommands : [];
      ctx.emit(rt.sessionId, "commands", { commands: rt.commands });
      return;
    }
    case "usage_update":
      ctx.emit(rt.sessionId, "usage", { used: u.used ?? null, size: u.size ?? null });
      return;
    case "config_option_update": {
      if (Array.isArray(u.configOptions)) {
        rt.configOptions = u.configOptions;
        ctx.applyConfig(rt, { configOptions: u.configOptions }, true);
      }
      return;
    }
    case "current_mode_update": {
      if (typeof u.currentModeId === "string") {
        const rec = ctx.store.updateSession(rt.sessionId, { mode: u.currentModeId });
        if (rec) ctx.emit(rt.sessionId, "session.updated", { session: rec });
      }
      return;
    }
    case "plan": {
      ctx.emit(rt.sessionId, "plan", { entries: u.entries || [] });
      return;
    }
    case "notice": {
      const text = typeof u.text === "string" ? u.text : typeof u.message === "string" ? u.message : "";
      if (text) ctx.emit(rt.sessionId, "notice", { text, tone: u.tone || "info" });
      return;
    }
    default: {
      const variant = oneLine(su || "(missing)", 120) || "(missing)";
      if (rt.unknownUpdateVariants.has(variant)) return;
      rt.unknownUpdateVariants.add(variant);
      ctx.emit(rt.sessionId, "notice", {
        text: `Unknown ACP session/update variant "${variant}" was ignored.`,
        tone: "warn",
      });
      return;
    }
  }
}
