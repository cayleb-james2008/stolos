// An agent can make a broken change look right by rewriting the test that would have caught it. So when lines of
// tests from before are gone, those tests are put back as they were and run against the new code.
import path from "node:path";
import type { FileChange } from "../snapshots.ts";
import type { CheckRun } from "../checks.ts";
import { brokenNow, excerpt, list } from "./compare.ts";

const TEST_FILE = /(^|\/)(tests?|specs?|__tests__|e2e)\/|[._-](test|spec)s?\.[a-z]+$|(^|\/)(test_[^/]*|conftest)\.py$/i;
export const isTestFile = (file: string): boolean => TEST_FILE.test(file);

/** Test files from before that lost lines. Tests that were only added leave the old ones as they were. */
export const rewrittenTests = (files: FileChange[]): string[] =>
  files.filter((f) => f.status !== "added" && (f.status === "deleted" || f.removed > 0 || f.binary) && isTestFile(f.path)).map((f) => f.path);

/** Options and names that run only some of a file's tests. */
const PART = /\s(-k|-t|-g|--grep|--test-name-pattern|--testNamePattern|--filter)\b|::|\.[A-Z]\w*(\.\w+)*(\s|$)/;

/** The smallest command that runs all of these files, else the whole check. */
export function commandFor(files: string[], commands: string[], whole: string): string {
  const stems = files.map((f) => path.basename(f).replace(/\.[^.]+$/, ""));
  return commands.filter((c) => !PART.test(c) && stems.every((s) => c.includes(s))).sort((a, b) => a.length - b.length)[0] ?? whole;
}

/** Which old tests fail on the new code, and what to tell the agent. */
export type OldTests = { files: string[]; names: string[]; message: string };

export function outdated(files: string[], run: CheckRun, before: CheckRun): OldTests | null {
  if (run.exit === 0) return null;
  const names = brokenNow(before, { names: run.summary.names, failed: run.summary.failed });
  if (!names) return null;
  return {
    files,
    names,
    message: [
      "You rewrote tests that were there before: " + files.join(", ") + ". Put back as they were, they fail on your code" + (names.length ? ":\n" + list(names) : "."),
      "Output:\n" + excerpt(run.output, names),
      "Look for a way to do what the user asked with these tests as they were: then put them back and change the code instead. Only where the request itself contradicts one of them, leave your version, and say in your reply what behaves differently now.",
    ].join("\n"),
  };
}
