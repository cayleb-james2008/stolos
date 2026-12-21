import type { DiffPreview, TurnUndoResult } from "./types";
import type { Transcript } from "./reduce";

export type RunChangeGroup = {
  path: string;
  edits: number;
  diffs: Array<{ id: string; diff: DiffPreview }>;
};

function isNoOpEdit(toolKind: string | undefined, diff: DiffPreview): boolean {
  if (toolKind !== "edit") return false;
  if (diff.changed !== undefined) return diff.changed === false;
  return !diff.created && diff.additions === 0 && diff.deletions === 0;
}

/** Every file a run has changed, from completed tool cards and the per-turn receipts. */
export function collectRunChanges(transcript: Transcript): RunChangeGroup[] {
  const groups = new Map<string, { path: string; gateEdits: number; diffs: Array<{ id: string; diff: DiffPreview }> }>();
  const ensure = (p: string) => {
    const key = p || "\u0000shell";
    let g = groups.get(key);
    if (!g) {
      g = { path: p, gateEdits: 0, diffs: [] };
      groups.set(key, g);
    }
    return g;
  };
  for (const id of transcript.toolOrder) {
    const tool = transcript.tools[id];
    if (!tool || !tool.diff || tool.status !== "completed") continue;
    if (isNoOpEdit(tool.kind, tool.diff)) continue;
    ensure(tool.diff.path || "").diffs.push({ id: tool.toolCallId, diff: tool.diff });
  }
  for (const it of transcript.items) {
    if (it.kind !== "proof") continue;
    for (const e of it.gate.edits) ensure(e.path || "").gateEdits += 1;
  }
  return [...groups.values()]
    .map((g) => ({
      path: g.path,
      edits: Math.max(g.gateEdits, g.diffs.length),
      diffs: g.diffs,
    }))
    .filter((g) => g.edits > 0 || g.diffs.length > 0);
}

export function changesSummary(groups: RunChangeGroup[]): string {
  const files = groups.filter((g) => g.path).length;
  const shell = groups.some((g) => !g.path);
  if (files === 0 && !shell) return "No changes";
  if (shell) {
    const n = files + 1;
    return n + (n === 1 ? " change" : " changes");
  }
  return files + (files === 1 ? " file changed" : " files changed");
}

/** Turn undo results in transcript order, newest last. */
export function collectUndoResults(transcript: Transcript): TurnUndoResult[] {
  const out: TurnUndoResult[] = [];
  for (const it of transcript.items) {
    if (it.kind !== "proof") continue;
    const result = it.gate.undo?.result;
    if (result) out.push(result);
  }
  return out;
}

/** Latest undo state that mentions one workspace file path. */
export function undoStateForPath(results: TurnUndoResult[], path: string): { restored: boolean; reason?: string } | null {
  let found: { restored: boolean; reason?: string } | null = null;
  for (const result of results) {
    if (result.restored.includes(path)) found = { restored: true };
    const blocked = result.notRestored.find((item) => item.path === path);
    if (blocked) found = { restored: false, reason: blocked.reason };
  }
  return found;
}
