// What the app has measured for each model and job shape: how solo and a helper did on real runs. Kept in the data
// folder, so it survives a restart and a new project starts with it. Missing or unreadable means no helper is allowed.
import fs from "node:fs";
import path from "node:path";
import { ensurePrivateDir, writePrivateFileSync } from "../util.ts";

export type Tally = { runs: number; right: number; seconds: number };
export type Side = "solo" | "helper";
export type ShapeTally = Record<Side, Tally>;
export type HelperRecord = { version: 2; models: Record<string, Record<string, ShapeTally>> };

export const DEFAULT_MODEL = "default";
export const LEGACY_MODEL = "legacy/unknown";

/** At least this many measured runs on each side, so one lucky or unlucky job cannot turn a helper on. */
const MIN_RUNS = 3;

export const emptyRecord = (): HelperRecord => ({ version: 2, models: {} });
export const recordFile = (dir: string): string => path.join(dir, "helper-record.json");
const emptyTally = (): Tally => ({ runs: 0, right: 0, seconds: 0 });
const finite = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0);
const keyOf = (modelKey?: string): string => (modelKey && modelKey.trim()) || DEFAULT_MODEL;

function validTally(raw: unknown): Tally {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { runs: finite(o.runs), right: Math.min(finite(o.right), finite(o.runs)), seconds: finite(o.seconds) };
}

function parseShapes(raw: unknown): Record<string, ShapeTally> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const shapes: Record<string, ShapeTally> = {};
  for (const [shape, row] of Object.entries(raw as Record<string, unknown>)) {
    const o = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
    shapes[shape] = { solo: validTally(o.solo), helper: validTally(o.helper) };
  }
  return shapes;
}

/** Parse a record's text. Migrates v1 records into models["legacy/unknown"]. Null when untrusted. */
function parse(text: string): HelperRecord | null {
  try {
    const raw = JSON.parse(text) as { version?: unknown; shapes?: unknown; models?: unknown };
    if (raw.version === 1) {
      const shapes = parseShapes(raw.shapes);
      if (!shapes) return null;
      const rec = emptyRecord();
      if (Object.keys(shapes).length) rec.models[LEGACY_MODEL] = shapes;
      return rec;
    }
    if (raw.version !== 2 || !raw.models || typeof raw.models !== "object" || Array.isArray(raw.models)) return null;
    const rec = emptyRecord();
    for (const [model, rawShapes] of Object.entries(raw.models as Record<string, unknown>)) {
      const shapes = parseShapes(rawShapes);
      if (shapes) rec.models[model] = shapes;
    }
    return rec;
  } catch {
    return null;
  }
}

/** The measured record, or an empty one when it is missing or not ours to trust. Never throws. */
export function loadRecord(dir: string): HelperRecord {
  if (!dir) return emptyRecord();
  try {
    return parse(fs.readFileSync(recordFile(dir), "utf8")) ?? emptyRecord();
  } catch {
    return emptyRecord();
  }
}

/** Add one finished run for a model, shape and side, and keep it on disk. An unreadable old file is moved aside, not lost. */
export function rememberRun(dir: string, shape: string, side: Side, right: boolean, seconds: number, modelKey?: string): void {
  const file = recordFile(dir);
  let rec = emptyRecord();
  let old: string | null = null;
  try {
    old = fs.readFileSync(file, "utf8");
  } catch {
    old = null;
  }
  if (old !== null) {
    const parsed = parse(old);
    if (parsed) rec = parsed;
    else {
      try {
        fs.renameSync(file, file + ".corrupt-" + Date.now());
      } catch {
        // a file we cannot rename is replaced below
      }
    }
  }
  const bucket = (rec.models[keyOf(modelKey)] ??= {});
  const row = (bucket[shape] ??= { solo: emptyTally(), helper: emptyTally() });
  row[side].runs += 1;
  if (right) row[side].right += 1;
  row[side].seconds += finite(seconds);
  ensurePrivateDir(dir);
  const tmp = file + ".tmp-" + process.pid;
  writePrivateFileSync(tmp, JSON.stringify(rec, null, 2));
  fs.renameSync(tmp, file);
}

/** Telemetry comparison: whether measured helper runs outperformed solo on correctness. */
export function helperBeatsSolo(rec: HelperRecord, shape: string, modelKey?: string): boolean {
  const row = rec.models[keyOf(modelKey)]?.[shape];
  if (!row) return false;
  const { solo, helper } = row;
  if (solo.runs < MIN_RUNS || helper.runs < MIN_RUNS) return false;
  return helper.right / helper.runs > solo.right / solo.runs;
}

/**
 * Dynamic helpers are ON by default (no Catch-22 waiting for prior helper runs, and never blocked just for taking
 * extra wall-clock seconds on cold review). Telemetry only disables a shape when measured helper accuracy drops
 * strictly below solo accuracy after MIN_RUNS on both sides.
 */
export function helperAllowed(dir: string, shape: string, modelKey?: string): boolean {
  if (!dir) return false;
  const row = loadRecord(dir).models[keyOf(modelKey)]?.[shape];
  if (!row) return true;
  const { solo, helper } = row;
  if (solo.runs < MIN_RUNS || helper.runs < MIN_RUNS) return true;
  return helper.right / helper.runs >= solo.right / solo.runs;
}

/** Non-blocking telemetry snapshot for UI and diagnostics. */
export function helperTelemetry(dir: string, shape: string, modelKey?: string): {
  allowed: boolean;
  beatsSolo: boolean;
  solo: Tally;
  helper: Tally;
} {
  const rec = loadRecord(dir);
  const row = rec.models[keyOf(modelKey)]?.[shape] ?? { solo: emptyTally(), helper: emptyTally() };
  return {
    allowed: helperAllowed(dir, shape, modelKey),
    beatsSolo: helperBeatsSolo(rec, shape, modelKey),
    solo: row.solo,
    helper: row.helper,
  };
}
