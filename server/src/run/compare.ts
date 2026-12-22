// What a failed check means: which failures are the change's own, and how the agent is told.
import type { CheckRun } from "../checks.ts";
import type { CheckFact } from "./proof.ts";

const MAX_NAMES = 30;
const MAX_EXCERPT = 6000;

/** What fails now and did not fail on the files from before the change. Null when the change added no
 *  failure; an empty list when it did but the output does not name it. */
export function brokenNow(before: CheckRun, after: Pick<CheckFact, "names" | "failed">): string[] | null {
  if (before.exit === 0) return after.names;
  // A run that named nothing (its test file did not exist yet) did not show these failing either.
  const had = new Set(before.summary.names);
  if (after.names.length) {
    const fresh = after.names.filter((name) => !had.has(name));
    return fresh.length ? fresh : null;
  }
  const { failed } = before.summary;
  return failed !== null && after.failed !== null && after.failed > failed ? [] : null;
}

/** The part of the output about these failures, or its end when it does not say more. */
export function excerpt(output: string, names: string[]): string {
  const lines = output.split("\n");
  const parts: string[] = [];
  let left = MAX_EXCERPT;
  for (const name of names.slice(0, 5)) {
    const short = name.split("::").at(-1)!;
    // pytest and cargo head the details with the name between lines; the others give them last.
    const head = lines.findIndex((l) => /^(?:__|---- )/.test(l) && l.includes(" " + short + " "));
    const at = head >= 0 ? head : lines.findLastIndex((l) => l.includes(short));
    if (at < 0 || left < 200) continue;
    const part = lines.slice(at, at + 40).join("\n").slice(0, left);
    parts.push(part);
    left -= part.length;
  }
  return parts.length ? parts.join("\n[...]\n") : output.slice(-MAX_EXCERPT);
}

export const list = (names: string[]): string =>
  names.slice(0, MAX_NAMES).map((n) => "- " + n.slice(0, 200)).join("\n") + (names.length > MAX_NAMES ? "\n- and " + (names.length - MAX_NAMES) + " more" : "");

const others = (names: string[], broke: string[]): string[] => names.filter((n) => !broke.includes(n));

/** The answer to the agent's own check. */
export function answerFor(run: CheckFact, o: { before: CheckRun | null; unchanged: boolean; log: string }): string {
  const counted = run.failed === null ? "" : ": " + run.line;
  const head = run.command + "\n" + (run.exit === 0 ? "Passed" : "Failed (exit code " + run.exit + ")") + " after " + Math.round(run.seconds) + " s" + counted + ".";
  const say = (...parts: string[]) => [head, ...parts, "Full output: " + o.log].filter(Boolean).join("\n");
  if (run.exit === 0) return say();
  const named = run.names.length ? list(run.names) : "";
  if (o.unchanged) return say("You have not changed any file yet, so this was there before your work.", named || excerpt(run.output, []));
  if (!o.before) return say("It is not known whether this failed before your change too.", named, "Output:\n" + excerpt(run.output, run.names));
  const broke = brokenNow(o.before, run);
  if (!broke) return say("It fails the same way on the files from before your change. If this is what the job is about, it is not done yet. If not, leave it and name it in your report.", named);
  const old = others(run.names, broke);
  return say(
    broke.length ? "New since your change:\n" + list(broke) : o.before.exit === 0 ? "It passed on the files from before your change." : "More fails than before your change.",
    o.before.exit !== 0 && old.length ? "Failed before your change too; leave these unless they are the job:\n" + list(old) : "",
    "Output:\n" + excerpt(run.output, broke),
  );
}

/** Sent back when the change broke something. */
export function repairMessage(check: CheckFact, before: CheckRun, broke: string[]): string {
  const old = before.exit === 0 ? [] : others(check.names, broke);
  return [
    "The check failed on your changed files, and " + (broke.length ? "these did not fail on the files from before your change:\n" + list(broke) : before.exit === 0 ? "it passed on the files from before your change." : "more fails than before your change."),
    old.length ? "The other " + old.length + " failed before your change too. They are not yours: leave them." : "",
    "Fix the cause in the code, then run it again. Do not change the check or weaken a test. If it passes when you run it again without a change, it is flaky: change nothing and say so.",
    "Command: " + check.command + "\nExit code: " + check.exit + "\nOutput:\n" + excerpt(check.output, broke),
  ].filter(Boolean).join("\n");
}
