import { previewForTool, toolCommand, toolPaths } from "./diff.ts";
import { extractExitCode, extractPassed, isCheckTool, isExecuteTool, isMutatingCommand, isMutationTool, normalizedToolPath, MAX_TOOL_TEXT, capToolStrings } from "./tools.ts";
import type { Store } from "./store.ts";
import type { ToolState } from "./types.ts";
import type { Runtime } from "./engine-types.ts";
import type { EngineEmit } from "./engine-recovery.ts";

export type ToolUpdateCtx = {
  store: Store;
  tick: () => number;
  emit: EngineEmit;
  recordSnapshot: (
    rt: Runtime,
    project: { path: string },
    abs: string,
    beforeBytes: Buffer | null,
    existed: boolean,
    snapshotKey: string | null,
    kind: string | undefined,
  ) => void;
};

function newStatusIsSafe(status: string | undefined): boolean {
  return status === "pending";
}

export function handleToolUpdate(ctx: ToolUpdateCtx, rt: Runtime, u: any, isFirst: boolean): void {
  const id = String(u.toolCallId || "");
  if (!id) return;
  const existing = rt.tools.get(id);
  const first = !existing;
  const merged: ToolState = existing ? { ...existing } : { toolCallId: id, status: String(u.status || "pending") };
  const hadRawInput = Boolean(existing && existing.rawInput !== undefined);
  for (const k of ["name", "title", "kind", "status", "rawInput", "rawOutput", "content", "locations"] as const) {
    if (u[k] !== undefined) (merged as any)[k] = u[k];
  }
  if (merged.rawInput !== undefined) merged.rawInput = capToolStrings(merged.rawInput, MAX_TOOL_TEXT, false);
  if (merged.rawOutput !== undefined) merged.rawOutput = capToolStrings(merged.rawOutput, MAX_TOOL_TEXT, true);
  if (merged.content !== undefined) merged.content = capToolStrings(merged.content, MAX_TOOL_TEXT, true) as ToolState["content"];
  if (u._meta && typeof u._meta === "object") merged.meta = { ...(merged.meta || {}), ...u._meta };
  if (!merged.status) merged.status = "pending";

  const rawInputChanged = u.rawInput !== undefined && JSON.stringify(u.rawInput) !== JSON.stringify(existing?.rawInput);
  const kindChanged = u.kind !== undefined && existing?.kind !== u.kind;
  const project = ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "");
  if (project && merged.rawInput !== undefined && (first || !hadRawInput || rawInputChanged || kindChanged)) {
    // Only trust a "same bytes" preview when it is computed before the tool finishes; a preview
    // computed on the completion update may read the post-edit file as the before state.
    const observedBefore = newStatusIsSafe(merged.status);
    merged.diff = previewForTool(project.path, merged, (abs, beforeBytes, existed) => {
      if (observedBefore && isMutationTool(merged)) {
        ctx.recordSnapshot(rt, project, abs, beforeBytes, existed, id, merged.kind || merged.name);
      }
    });
    if (merged.diff && !observedBefore) merged.diff = { ...merged.diff, changed: true };
  }

  const prevStatus = existing?.status;
  const newStatus = merged.status;
  const finished = (newStatus === "completed" || newStatus === "failed") && prevStatus !== newStatus;
  if (finished && rt.turn) {
    const at = ctx.tick();
    if (isMutationTool(merged) && newStatus === "completed") {
      const rawEditPath = toolPaths(merged.rawInput);
      const editPath = rawEditPath ? normalizedToolPath(rawEditPath, project?.path) : null;
      // A write that leaves an existing file byte-identical is not a change; don't count it as an edit.
      const noOpEdit =
        merged.kind === "edit" &&
        Boolean(merged.diff) &&
        (merged.diff!.changed !== undefined
          ? merged.diff!.changed === false
          : !merged.diff!.created && merged.diff!.additions === 0 && merged.diff!.deletions === 0);
      if (!noOpEdit && !rt.turn.edits.some((e) => e.toolCallId === id && e.path === editPath)) {
        const anonymous = [...rt.turn.edits].reverse().find((e) => !e.toolCallId && e.path === editPath);
        if (anonymous) anonymous.toolCallId = id;
        else rt.turn.edits.push({ path: editPath, at, toolCallId: id, kind: merged.kind || merged.name || "edit" });
      }
    }
    if (isExecuteTool(merged)) {
      const command = toolCommand(merged.rawInput);
      // Shell commands that write files are edits even when the engine did not report an edit tool;
      // a failed command may have written a partial file before exiting.
      if (isMutatingCommand(command) && !rt.turn.edits.some((e) => e.toolCallId === id && e.kind === "shell")) {
        rt.turn.edits.push({ path: null, at, toolCallId: id, kind: "shell" });
      }
    }
    if (isCheckTool(merged)) {
      const exitCode = extractExitCode(merged);
      const passed = extractPassed(merged, exitCode);
      rt.turn.checks.push({
        command: toolCommand(merged.rawInput) || merged.title || merged.name || "command",
        exitCode,
        passed,
        at,
        toolCallId: id,
      });
    }
  }

  rt.tools.set(id, merged);
  ctx.emit(rt.sessionId, first ? "tool.call" : "tool.update", { tool: merged });
}
