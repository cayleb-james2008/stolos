import { previewForTool, toolCommand, toolPaths } from "./diff.ts";
import { captureArtifactBaselineBeforeCommand, markEditStarted } from "./done-contract.ts";
import { attachContractBaselineSeq, noteEvidenceEvent, noteToolEvent } from "./evidence.ts";
import { discardSnapshot } from "./engine-writes.ts";
import { beginTurnUndo } from "./engine-undo.ts";
import { buildToolAction, classifyDoorTS, runtimeDoorVerdict } from "./door.ts";
import { modeRunsOneWay, modeRunsReversible, normalizePermissionMode, type PermissionMode } from "./permission-mode.ts";
import { resolveWithin } from "./util.ts";
import { parseTestFailure } from "./check-summary.ts";
import { extractExitCode, extractPassed, isCheckCommand, isCheckTool, isExecuteTool, isMutatingCommand, isMutationTool, normalizedToolPath, outputText, sanitizeToolKind, sanitizeToolName, MAX_TOOL_TEXT, capToolStrings } from "./tools.ts";
import { captureWorkspaceSnapshot, shellStepChanges, type WorkspaceStepChange } from "./workspace-diff.ts";
import { chainVerifyCommands, isProductEdit, OUTPUT_TAIL_MAX, tailText } from "./autonomy.ts";
import type { PermissionWaiter } from "./tools.ts";
import type { ToolState } from "./types.ts";
import type { Runtime, ToolUpdateCtx } from "./engine-types.ts";

function newStatusIsSafe(status: string | undefined): boolean {
  return status === "pending";
}

export function finishFsWriteTool(
  ctx: Pick<ToolUpdateCtx, "emit">,
  rt: Runtime,
  w: PermissionWaiter,
  status: "completed" | "failed",
  text: string,
): void {
  const id = w.fsToolId || "fs_" + w.rpcId;
  const existing = rt.tools.get(id);
  if (!existing) return;
  const updated: ToolState = {
    ...existing,
    status,
    content: [{ type: "content", content: { type: "text", text } }],
  };
  rt.tools.set(id, updated);
  noteToolEvent(rt.turn, ctx.emit(rt.sessionId, "tool.update", { tool: updated }), id);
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
  if (merged.kind !== undefined) merged.kind = sanitizeToolKind(merged.kind);
  if (merged.name !== undefined) merged.name = sanitizeToolName(merged.name);
  if (merged.rawInput !== undefined) merged.rawInput = capToolStrings(merged.rawInput, MAX_TOOL_TEXT, false);
  if (merged.rawOutput !== undefined) merged.rawOutput = capToolStrings(merged.rawOutput, MAX_TOOL_TEXT, true);
  if (merged.content !== undefined) merged.content = capToolStrings(merged.content, MAX_TOOL_TEXT, true) as ToolState["content"];
  if (u._meta && typeof u._meta === "object") merged.meta = { ...(merged.meta || {}), ...u._meta };
  if (!merged.status) merged.status = "pending";

  const rawInputChanged = u.rawInput !== undefined && JSON.stringify(u.rawInput) !== JSON.stringify(existing?.rawInput);
  const kindChanged = u.kind !== undefined && existing?.kind !== u.kind;
  const project = ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "");
  const willMutate = isMutationTool(merged) || (isExecuteTool(merged) && isMutatingCommand(toolCommand(merged.rawInput)));
  if (rt.turn && project && !rt.turn.undoBaseline && (willMutate || isExecuteTool(merged))) {
    beginTurnUndo(rt.turn, project.path);
  }
  // Snapshot the workspace before a shell command can run, so a write inside any command shape
  // (heredoc interpreter, redirect, sed -i, mv, ...) is detected by a real before/after diff.
  if (rt.turn && project && isExecuteTool(merged) && merged.status !== "completed" && merged.status !== "failed") {
    if (!rt.turn.stepSnapshots) rt.turn.stepSnapshots = new Map();
    if (!rt.turn.stepSnapshots.has(id)) {
      const snap = captureWorkspaceSnapshot(project.path);
      if (snap) rt.turn.stepSnapshots.set(id, snap);
    }
    if (rt.turn.done_contract && !rt.turn.baselineCaptured && !rt.turn.editStarted) {
      captureArtifactBaselineBeforeCommand(project.path, rt.turn, ctx.tick());
    }
  }
  if (rt.turn && project && willMutate) {
    const contract = markEditStarted(project.path, rt.turn, ctx.tick());
    if (contract) {
      const ev = ctx.emit(rt.sessionId, "done_contract", { turnId: rt.turn.id, done_contract: contract });
      noteEvidenceEvent(rt.turn, ev);
      attachContractBaselineSeq(contract, ev.seq);
    }
  }
  if (project && merged.rawInput !== undefined && (first || !hadRawInput || rawInputChanged || kindChanged)) {
    // Only trust a "same bytes" preview when it is computed before the tool finishes; a preview
    // computed on the completion update may read the post-edit file as the before state.
    const observedBefore = newStatusIsSafe(merged.status);
    merged.diff = previewForTool(project.path, merged);
    if (merged.diff && !observedBefore) merged.diff = { ...merged.diff, changed: true };
  }

  const prevStatus = existing?.status;
  const newStatus = merged.status;
  const finished = (newStatus === "completed" || newStatus === "failed") && prevStatus !== newStatus;
  if (finished && rt.turn) {
    const at = ctx.tick();
    const command = isExecuteTool(merged) ? toolCommand(merged.rawInput) : "";
    let shellChange: WorkspaceStepChange | null = null;
    if (isExecuteTool(merged)) {
      const before = rt.turn.stepSnapshots?.get(id) || null;
      rt.turn.stepSnapshots?.delete(id);
      const after = before && project ? captureWorkspaceSnapshot(project.path) : null;
      shellChange = shellStepChanges({ before, after, command });
      const shellWrote = (shellChange.source === "snapshot" && shellChange.paths.length > 0) || shellChange.source === "command";
      if (shellWrote && project && rt.turn.done_contract && !rt.turn.baselineCaptured && !rt.turn.editStarted) {
        const contract = markEditStarted(project.path, rt.turn, at);
        if (contract) {
          const ev = ctx.emit(rt.sessionId, "done_contract", { turnId: rt.turn.id, done_contract: contract });
          noteEvidenceEvent(rt.turn, ev);
          attachContractBaselineSeq(contract, ev.seq);
        }
      } else if (shellWrote) {
        rt.turn.editStarted = true;
      }
    }
    const mode: PermissionMode = normalizePermissionMode(ctx.store.getSession(rt.sessionId)?.mode);
    let fallback: { approval: string; doorClass: string; doorReason: string } | null = null;
    if (project && !rt.turn.approvalInfo?.has(id)) {
      const action = buildToolAction(project.path, merged);
      const door = runtimeDoorVerdict(action, classifyDoorTS(action), project.path, rt.turn);
      const canAuto =
        door.doorClass === "read-only" ||
        modeRunsOneWay(mode) ||
        (modeRunsReversible(mode) && door.doorClass === "reversible");
      if (canAuto) fallback = { approval: "auto_approval", doorClass: door.doorClass, doorReason: door.doorReason };
    }
    if (fallback) {
      if (!rt.turn.approvalInfo) rt.turn.approvalInfo = new Map();
      rt.turn.approvalInfo.set(id, { seq: 0, ...fallback });
    }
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
      if (noOpEdit && project && rawEditPath) {
        const abs = resolveWithin(project.path, rawEditPath);
        if (abs) discardSnapshot({ store: ctx.store }, rt, project, abs, id);
      }
      if (!noOpEdit && !rt.turn.edits.some((e) => e.toolCallId === id && e.path === editPath)) {
        const anonymous = [...rt.turn.edits].reverse().find((e) => !e.toolCallId && e.path === editPath);
        if (anonymous) anonymous.toolCallId = id;
        else rt.turn.edits.push({ path: editPath, at, toolCallId: id, kind: merged.kind || merged.name || "edit" });
      }
    }
    if (isExecuteTool(merged)) {
      if (fallback?.doorClass === "read-only" && !rt.turn.readOnly.some((ro) => ro.toolCallId === id)) {
        rt.turn.readOnly.push({
          command,
          rule: fallback.doorReason,
          at,
          toolCallId: id,
          approval: fallback.approval,
          doorClass: fallback.doorClass,
          doorReason: fallback.doorReason,
        });
      }
      const reportedExit = extractExitCode(merged);
      const passed = extractPassed(merged, reportedExit);
      // fx's ACP shell result reports success as status "completed" and failure as status "failed"
      // without a numeric exit code. Record completed as exit 0 and other failure as exit 1 so every
      // shell command has an outcome, failed baselines stay real failures, and one-way commands can
      // be judged honestly. A timeout keeps no exit code because the command did not finish.
      const rawOut = merged.rawOutput;
      const timedOut = Boolean(rawOut && typeof rawOut === "object" && ((rawOut as Record<string, unknown>).timed_out === true || (rawOut as Record<string, unknown>).timedOut === true));
      const exitCode =
        reportedExit !== null
          ? reportedExit
          : newStatus === "completed" && passed
            ? 0
            : newStatus === "failed" && !timedOut
              ? 1
              : null;
      const outcome = newStatus === "completed" && passed ? "ok" : "failed";
      for (const ro of rt.turn.readOnly) {
        if (ro.toolCallId !== id) continue;
        ro.exitCode = exitCode;
        ro.outcome = outcome;
      }
      const approvalInfo = rt.turn.approvalInfo?.get(id);
      const approvedOneWay = approvalInfo?.doorClass === "one-way" && Boolean(approvalInfo?.approval);
      const readOnly = rt.turn.readOnly.some((ro) => ro.toolCallId === id);
      const checkTool = isCheckTool(merged) && !readOnly;
      // A shell step that changed files is an edit, whatever the command shape (heredoc interpreter,
      // redirect, sed -i, mv, ...), even when the same step also ran a check. The before/after
      // workspace snapshot names the files; the command parser is the fallback without a snapshot.
      const changedPaths = shellChange?.paths || [];
      const shellWriteDetected = shellChange
        ? shellChange.source === "snapshot"
          ? shellChange.paths.length > 0
          : shellChange.source === "command"
        : false;
      // When no visible file changed, keep the existing record for a failed or approved mutating
      // command so its outcome and approval stay visible (for example a delete that found no file).
      const recordShell =
        changedPaths.length > 0 ||
        shellWriteDetected ||
        (!checkTool && !readOnly && (isMutatingCommand(command) || approvedOneWay));
      if (recordShell) {
        if (changedPaths.length > 0) {
          for (const rawPath of changedPaths) {
            const pathValue = project ? normalizedToolPath(rawPath, project.path) : rawPath;
            if (rt.turn.edits.some((e) => e.toolCallId === id && e.kind === "shell" && e.path === pathValue)) continue;
            rt.turn.edits.push({ path: pathValue, at, toolCallId: id, kind: "shell", exitCode, outcome, command });
          }
        } else {
          const existingEdit = rt.turn.edits.find((e) => e.toolCallId === id && e.kind === "shell");
          if (existingEdit) {
            existingEdit.exitCode = exitCode;
            existingEdit.outcome = outcome;
            existingEdit.command = command;
          } else {
            rt.turn.edits.push({ path: null, at, toolCallId: id, kind: "shell", exitCode, outcome, command });
          }
        }
      }
      const checkOutput = outputText(merged.rawOutput, merged.content);
      const outputTail = tailText(checkOutput, OUTPUT_TAIL_MAX);
      if (rt.turn.autonomy?.kind === "repair" && isCheckTool(merged) && !readOnly) {
        const sameCommand = (command || "").trim() === rt.turn.autonomy.failure.command.trim();
        const hasSuccessfulEdit = rt.turn.edits.some((e) => isProductEdit(e));
        if (sameCommand && !hasSuccessfulEdit) rt.turn.repairUnchangedRerun = true;
      }
      if (checkTool) {
        const failure = passed ? null : parseTestFailure(checkOutput);
        rt.turn.checks.push({
          command: command || merged.title || merged.name || "command",
          exitCode,
          passed,
          at,
          toolCallId: id,
          outputTail,
          ...(failure?.failedTests.length ? { failedTests: failure.failedTests, passedTests: failure.passedTests } : {}),
        });
      } else if (!readOnly && approvedOneWay && chainVerifyCommands(command).length > 0) {
        // An approved one-way shell chain can hide a check after a mutation (for example
        // `rm old.js && npm test`). Record every allowlisted verification command in it as a real
        // check after the chain edit, with the chain's real exit status and output tail.
        const embedded = chainVerifyCommands(command);
        const chainOk = outcome === "ok" && exitCode === 0;
        for (const seg of embedded) {
          const failure = chainOk ? null : parseTestFailure(checkOutput);
          rt.turn.checks.push({
            command: seg,
            exitCode: chainOk ? 0 : exitCode,
            passed: chainOk,
            at: ctx.tick(),
            toolCallId: id,
            outputTail,
            ...(failure?.failedTests.length ? { failedTests: failure.failedTests, passedTests: failure.passedTests } : {}),
            ...(approvalInfo
              ? {
                  approval: approvalInfo.approval,
                  doorClass: approvalInfo.doorClass,
                  doorReason: "Check ran inside an approved one-way shell chain: " + (approvalInfo.doorReason || "one-way"),
                }
              : {}),
          });
        }
      }
    }
  }

  rt.tools.set(id, merged);
  const ev = ctx.emit(rt.sessionId, first ? "tool.call" : "tool.update", { tool: merged });
  noteToolEvent(rt.turn, ev, id);
}
