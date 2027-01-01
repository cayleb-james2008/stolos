// Dynamic swarms: ON by default for high-stakes diffs (>= 3 files or >= 60 lines -> cross-family cold verifier)
// and multi-part tasks (>= 3 separate items -> parallel builders), with By-Job model routing.
import type { FileChange } from "../snapshots.ts";
import { helperAllowed, rememberRun } from "./helper-record.ts";
import { routeHelper, routingHint } from "./routing.ts";

/** A big job changes at least three files, or sixty lines in all. */
const BIG_FILES = 3;
const BIG_LINES = 60;

/** The job shapes the app tracks and routes on. */
export const BIG = "big";
export const SEPARATE = "separate";

/** The explicit list items of a request, when it lists at least three separate parts of twelve characters each. */
export function separateParts(message: string): string[] {
  const lines = message.replace(/\r/g, "").split("\n").flatMap((line) => line.split(/\s+(?=\d+[.)]\s)/));
  const items = lines
    .map((line) => line.trim())
    .filter((line) => /^(?:\d+[.)]|[-*•])\s+\S/.test(line))
    .map((line) => line.replace(/^(?:\d+[.)]|[-*•])\s+/, "").trim())
    .filter((line) => line.length >= 12);
  return items.length >= 3 ? items : [];
}

export function bigJob(files: FileChange[]): boolean {
  const lines = files.reduce((n, file) => n + (file.added || 0) + (file.removed || 0), 0);
  return files.length >= BIG_FILES || lines >= BIG_LINES;
}

/** What Stolos tells the agent when a big job is ready for cold cross-family verification, or null when not due. */
export function reviewRequest(files: FileChange[], dataDir: string, modelKey?: string): string | null {
  if (!bigJob(files) || !helperAllowed(dataDir, BIG, modelKey)) return null;
  const lines = files.reduce((n, file) => n + (file.added || 0) + (file.removed || 0), 0);
  const names = files.slice(0, 12).map((file) => file.path).join(", ");
  const route = routeHelper("verifier", { authorModel: modelKey });
  const familyNote = route.crossFamily ? ` (cross-family model: ${route.model})` : ` (model: ${route.model})`;
  return `[Stolos, not the user] This is a big job (${files.length} files changed, ${lines} lines). The work is ready to check. Start ONE fresh reviewer helper now${familyNote} on strictly this turn's changed files compared with the user's request, with no shared history and without scanning untouched code; use the reviewer role. Wait for its report. Fix any real gap it finds and run the covering tests again. Start no other helper. Changed files: ${names}.`;
}

/** What Stolos tells the agent when the request lists separate parts, with By-Job routing and worktree guidance. */
export function splitRequest(message: string, dataDir: string, modelKey?: string): string | null {
  const parts = separateParts(message);
  if (!parts.length || !helperAllowed(dataDir, SEPARATE, modelKey)) return null;
  const hints = [
    routingHint("scout", { authorModel: modelKey }),
    routingHint("builder", { authorModel: modelKey }),
    routingHint("verifier", { authorModel: modelKey }),
  ].join("; ");
  return `[Stolos, not the user] This request lists ${parts.length} separate parts. Split them across builder helpers now: one helper for each part, each in its own files with its own runnable check. Routing by job: ${hints}. Verify each helper's proof. Whatever a helper made in a copy is brought back into this folder before you say it is done.`;
}

/** Save how one finished turn went under each shape it had as non-blocking telemetry. */
export function rememberTurn(
  dataDir: string,
  run: { message: string; files: FileChange[]; helper: boolean; word: string; seconds: number; modelKey?: string },
): void {
  const right = run.word === "VERIFIED" || run.word === "ANSWERED";
  const shapes: string[] = [];
  if (bigJob(run.files)) shapes.push(BIG);
  if (separateParts(run.message).length) shapes.push(SEPARATE);
  for (const shape of shapes) rememberRun(dataDir, shape, run.helper ? "helper" : "solo", right, run.seconds, run.modelKey);
}
