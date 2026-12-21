import fs from "node:fs";
import path from "node:path";
import { previewForTool, toolPaths } from "./diff.ts";
import { markEditStarted } from "./done-contract.ts";
import { allowOptionFor, buildFsWriteAction, buildToolAction, classifyDoorTS, runtimeDoorVerdict } from "./door.ts";
import { beginTurnUndo } from "./engine-undo.ts";
import { autoAllowEnginePermission, autoAllowFsWrite, autoAllowReadOnly, emitPermissionRequest } from "./engine-auto.ts";
import { attachContractBaselineSeq, noteEvidenceEvent, noteToolEvent } from "./evidence.ts";
import { modeRunsOneWay, modeRunsReversible, normalizePermissionMode } from "./permission-mode.ts";
import { capToolStrings, isMutationTool, isSecretWorkspacePath, MAX_TOOL_TEXT, sanitizeToolKind, sanitizeToolName, validatePermissionOptions } from "./tools.ts";
import { isSecretWriteBlocked, openReadFileNoFollow, readBytesFromFd, resolveWithin, uid } from "./util.ts";
import type { PermissionOption, ToolState } from "./types.ts";
import type { PermissionWaiter } from "./tools.ts";
import type { RequestCtx, Runtime } from "./engine-types.ts";

export function handleRequest(ctx: RequestCtx, rt: Runtime, method: string, params: any, rpcId: number): void {
    const rec = ctx.store.getSession(rt.sessionId);
    const project = rec ? ctx.store.getProject(rec.projectId) : undefined;
    const conn = rt.conn;
    if (!conn) return;

    if (method === "session/request_permission") {
      let options: PermissionOption[];
      try {
        options = validatePermissionOptions(params?.options);
      } catch (err) {
        return conn.respondError(rpcId, -32602, "invalid permission options: " + String((err as Error).message || err));
      }
      const requestId = uid("perm");
      const incoming = params?.toolCall && typeof params.toolCall === "object" ? params.toolCall : {};
      const toolCallId = typeof incoming.toolCallId === "string" ? incoming.toolCallId : null;
      let merged: ToolState | null = toolCallId ? rt.tools.get(toolCallId) || null : null;
      if (toolCallId) {
        const base: ToolState = merged ? { ...merged } : { toolCallId, status: "pending" };
        for (const k of ["name", "title", "kind", "rawInput", "rawOutput", "content", "locations"] as const) {
          // Fill details only; keep richer info already reported by the tool_call update.
          if (incoming[k] !== undefined && (base[k] === undefined || base[k] === "" || (k === "title" && !merged))) {
            (base as any)[k] = incoming[k];
          }
        }
        if (base.kind !== undefined) base.kind = sanitizeToolKind(base.kind);
        if (base.name !== undefined) base.name = sanitizeToolName(base.name);
        if (base.rawInput !== undefined) base.rawInput = capToolStrings(base.rawInput, MAX_TOOL_TEXT, false);
        if (base.rawOutput !== undefined) base.rawOutput = capToolStrings(base.rawOutput, MAX_TOOL_TEXT, true);
        if (base.content !== undefined) base.content = capToolStrings(base.content, MAX_TOOL_TEXT, true) as ToolState["content"];
        if (project && base.rawInput !== undefined && !base.diff) {
          const preview = previewForTool(project.path, base);
          if (preview) base.diff = preview;
        }
        merged = base;
        rt.tools.set(toolCallId, base);
      }
      let mutationPath: string | undefined;
      if (merged && project && isMutationTool(merged)) {
        const rel = toolPaths(merged.rawInput);
        if (rel) mutationPath = resolveWithin(project.path, rel) || undefined;
      }
      const action = merged
        ? buildToolAction(project?.path || "", merged)
        : undefined;
      const turn = rt.turn;
      if (turn && project && !turn.undoBaseline) beginTurnUndo(turn, project.path);
      const door = runtimeDoorVerdict(action, classifyDoorTS(action ?? null), project?.path, turn);
      const waiter: PermissionWaiter = {
        rpcId,
        sessionId: rt.sessionId,
        requestId,
        toolCallId,
        requestedAt: Date.now(),
        options,
        mutationPath,
        ...(action ? { action } : {}),
        doorClass: door.doorClass,
        doorReason: door.doorReason,
      };
      rt.permissions.set(requestId, waiter);
      const grant = turn && !turn.done ? turn.reversibleGrant : null;
      const mode = normalizePermissionMode(rec?.mode);
      if (turn && !turn.done && door.doorClass === "read-only" && allowOptionFor(options)) {
        void autoAllowReadOnly(ctx, rt, requestId, turn, merged);
        return;
      }
      if (grant && turn && door.doorClass === "reversible" && allowOptionFor(options)) {
        void autoAllowEnginePermission(ctx, rt, requestId, turn, merged, { approval: "batch_approval" });
        return;
      }
      if (turn && !turn.done && modeRunsOneWay(mode)) {
        void autoAllowEnginePermission(ctx, rt, requestId, turn, merged, { approval: "auto_approval", allowOneWay: true, noCard: true });
        return;
      }
      if (turn && !turn.done && modeRunsReversible(mode) && door.doorClass === "reversible") {
        void autoAllowEnginePermission(ctx, rt, requestId, turn, merged, { approval: "auto_approval", noCard: true });
        return;
      }
      emitPermissionRequest(ctx, rt, waiter, project?.path, merged);
      return;
    }

    if (method === "fs/read_text_file") {
      if (!project) return conn.respondError(rpcId, -32603, "no project");
      const requested = String(params?.path || "");
      const abs = resolveWithin(project.path, requested);
      if (!abs) return conn.respondError(rpcId, -32602, "path outside workspace");
      // Check both the requested lexical path and the resolved target: a secret-named symlink to a
      // visible target must not bypass the guard.
      const lexical = path.resolve(project.path, requested);
      if (isSecretWorkspacePath(project.path, abs) || isSecretWorkspacePath(project.path, lexical)) {
        return conn.respondError(rpcId, -32602, "secret file cannot be read by the agent");
      }
      let opened: { fd: number; stat: fs.Stats } | null = null;
      try {
        opened = openReadFileNoFollow(abs);
        if (opened.stat.size > 2 * 1024 * 1024) {
          return conn.respondError(rpcId, -32602, "file too large for agent read (max 2 MB)");
        }
        let content = readBytesFromFd(opened.fd, Math.min(opened.stat.size, 2 * 1024 * 1024)).toString("utf8");
        if (typeof params?.line === "number" || typeof params?.limit === "number") {
          const lines = content.split("\n");
          const start = Math.max(0, (Number(params.line) || 1) - 1);
          const count = Number(params.limit) > 0 ? Number(params.limit) : 2000;
          content = lines.slice(start, start + count).join("\n");
        }
        conn.respond(rpcId, { content });
      } catch (err) {
        conn.respondError(rpcId, -32002, "read failed: " + String((err as Error).message || err));
      } finally {
        if (opened) {
          try {
            fs.closeSync(opened.fd);
          } catch {
            // ignore
          }
        }
      }
      return;
    }

    if (method === "fs/write_text_file") {
      if (!project) return conn.respondError(rpcId, -32603, "no project");
      const abs = resolveWithin(project.path, String(params?.path || ""));
      if (!abs) return conn.respondError(rpcId, -32602, "path outside workspace");
      if (isSecretWriteBlocked(project.path, abs, String(params?.path || ""))) {
        return conn.respondError(rpcId, -32602, "secret file cannot be written by the agent");
      }
      if (!rt.turn || rt.turn.done) return conn.respondError(rpcId, -32002, "No active turn for file write");
      if (!rt.turn.undoBaseline) beginTurnUndo(rt.turn, project.path);
      const contract = markEditStarted(project.path, rt.turn, ctx.tick());
      if (contract) {
        const ev = ctx.emit(rt.sessionId, "done_contract", { turnId: rt.turn.id, done_contract: contract });
        noteEvidenceEvent(rt.turn, ev);
        attachContractBaselineSeq(contract, ev.seq);
      }
      const content = String(params?.content ?? "");
      const mode = normalizePermissionMode(rec?.mode);
      const autoApproved = rt.allowAllWrites || rt.approvedWritePaths.has(abs);
      if (autoApproved) {
        const approvedToolId = rt.approvedWritePaths.get(abs) || null;
        rt.approvedWritePaths.delete(abs);
        let autoToolId = approvedToolId;
        if (!autoToolId) {
          for (const [, candidate] of rt.tools) {
            if (!candidate || candidate.status === "completed" || candidate.status === "failed") continue;
            if (!isMutationTool(candidate)) continue;
            const candidatePath = toolPaths(candidate.rawInput);
            if (candidatePath && resolveWithin(project.path, candidatePath) === abs) {
              autoToolId = candidate.toolCallId;
              break;
            }
          }
        }
        try {
          ctx.performFsWrite(rt, project, abs, content, autoToolId, approvedToolId || "fs_rpc_" + rpcId);
          conn.respond(rpcId, {});
        } catch (err) {
          conn.respondError(rpcId, -32002, "write failed: " + String((err as Error).message || err));
        }
        return;
      }
      const rel = path.relative(project.path, abs) || path.basename(abs);
      const requestId = uid("perm");
      // Reuse the engine's own pending edit tool for the same path when fx already announced it, so
      // one write is one tool card and one diff; otherwise create a synthetic tool card.
      let matchedTool: ToolState | null = null;
      for (const [, candidate] of rt.tools) {
        if (!candidate || candidate.status === "completed" || candidate.status === "failed") continue;
        if (!isMutationTool(candidate)) continue;
        const candidatePath = toolPaths(candidate.rawInput);
        if (!candidatePath) continue;
        if (resolveWithin(project.path, candidatePath) === abs) {
          matchedTool = candidate;
          break;
        }
      }
      let tool: ToolState;
      if (matchedTool) {
        const baseInput =
          matchedTool.rawInput && typeof matchedTool.rawInput === "object" && !Array.isArray(matchedTool.rawInput)
            ? { ...(matchedTool.rawInput as Record<string, unknown>) }
            : {};
        if (typeof baseInput.path !== "string" && typeof baseInput.file_path !== "string") baseInput.path = rel;
        const hasContent = ["content", "contents", "text", "old_string", "new_string", "oldText", "newText", "edits"].some(
          (k) => baseInput[k] !== undefined,
        );
        if (!hasContent) baseInput.content = content;
        const mergedForPreview: ToolState = { ...matchedTool, rawInput: baseInput };
        const preview = matchedTool.diff ?? previewForTool(project.path, mergedForPreview);
        tool = { ...mergedForPreview, ...(preview ? { diff: preview } : {}) };
        rt.tools.set(tool.toolCallId, tool);
        noteToolEvent(rt.turn, ctx.emit(rt.sessionId, "tool.update", { tool }), tool.toolCallId);
      } else {
        tool = {
          toolCallId: "fs_" + rpcId,
          name: "write_file",
          title: "Write file",
          kind: "edit",
          status: "pending",
          rawInput: { path: rel, content },
        };
        const preview = previewForTool(project.path, tool);
        if (preview) tool.diff = preview;
      }
      const options: PermissionOption[] = [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ];
      const action = buildFsWriteAction(rel);
      const door = runtimeDoorVerdict(action, classifyDoorTS(action), project.path, rt.turn);
      const waiter: PermissionWaiter = {
        rpcId,
        sessionId: rt.sessionId,
        requestId,
        toolCallId: tool.toolCallId,
        requestedAt: Date.now(),
        options,
        fsWrite: { path: String(params?.path || ""), rel, content },
        fsToolId: tool.toolCallId,
        action,
        doorClass: door.doorClass,
        doorReason: door.doorReason,
      };
      rt.permissions.set(requestId, waiter);
      if (!matchedTool) {
        rt.tools.set(tool.toolCallId, tool);
        noteToolEvent(rt.turn, ctx.emit(rt.sessionId, "tool.call", { tool }), tool.toolCallId);
      }
      const turn = rt.turn;
      const grant = turn && !turn.done ? turn.reversibleGrant : null;
      if (grant && turn && door.doorClass === "reversible" && allowOptionFor(options)) {
        void autoAllowFsWrite(ctx, rt, requestId, turn, waiter, { approval: "batch_approval" });
        return;
      }
      if (turn && !turn.done && modeRunsReversible(mode) && door.doorClass === "reversible") {
        void autoAllowFsWrite(ctx, rt, requestId, turn, waiter, { approval: "auto_approval", noCard: true });
        return;
      }
      emitPermissionRequest(ctx, rt, waiter, project.path, tool);
      return;
    }

    conn.respondError(rpcId, -32601, "Method not implemented by Fleet IDE: " + method);
  }
