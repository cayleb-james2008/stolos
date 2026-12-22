// Reads counts and failing test names from the output of common test runners.

export type Summary = { passed: number | null; failed: number | null; names: string[]; line: string };
type Counts = { passed: number | null; failed: number | null };

const all = (text: string, re: RegExp): RegExpMatchArray[] => [...text.matchAll(re)];
const total = (matches: RegExpMatchArray[], group = 1): number => matches.reduce((sum, m) => sum + Number(m[group]), 0);
/** The number in front of a word, as in "2 failed, 1 passed". */
const word = (text: string, name: string): number => Number(new RegExp("(\\d+) " + name).exec(text)?.[1] ?? 0);

function node(text: string): Counts | null {
  const passed = all(text, /^(?:ℹ|#) pass (\d+)$/gm);
  const failed = all(text, /^(?:ℹ|#) fail (\d+)$/gm);
  return passed.length || failed.length ? { passed: total(passed), failed: total(failed) } : null;
}

function cargo(text: string): Counts | null {
  const results = all(text, /^test result: \w+\. (\d+) passed; (\d+) failed;/gm);
  return results.length ? { passed: total(results, 1), failed: total(results, 2) } : null;
}

function pytest(text: string): Counts | null {
  const last = all(text, /^(?:=+ )?((?:no tests ran|\d+ (?:passed|failed|skipped|errors?|deselected|xfailed|xpassed|warnings?)).*?) in [\d.]+s\b.*$/gm).at(-1);
  return last ? { passed: word(last[1], "passed"), failed: word(last[1], "failed") + word(last[1], "errors?") } : null;
}

function unittest(text: string): Counts | null {
  const ran = all(text, /^Ran (\d+) tests? in /gm);
  if (!ran.length) return null;
  const notes = all(text, /^(?:OK|FAILED) \((.*)\)$/gm).map((m) => m[1]).join(" ");
  const count = (name: string) => total(all(notes, new RegExp(name + "=(\\d+)", "g")));
  const failed = count("failures") + count("errors") + count("unexpected successes");
  return { passed: total(ran) - failed - count("skipped") - count("expected failures"), failed };
}

/** Jest writes "Tests:  1 failed, 2 passed", Vitest "Tests  1 failed | 2 passed (3)". */
function jest(text: string): Counts | null {
  const last = all(text, /^\s*Tests:?\s{1,}(\d+ (?:failed|passed|skipped|todo).*)$/gm).at(-1);
  return last ? { passed: word(last[1], "passed"), failed: word(last[1], "failed") } : null;
}

/** go prints counts only with -v; otherwise a line per package. */
function go(text: string): Counts | null {
  const passed = all(text, /^\s*--- PASS: /gm).length;
  const failed = all(text, /^\s*--- FAIL: /gm).length;
  if (failed) return { passed: passed || null, failed };
  if (!/^ok\s+\S+\s+(\(cached\)|[\d.]+s)/m.test(text) || /^FAIL\b/m.test(text)) return passed ? { passed, failed: 0 } : null;
  return { passed: passed || null, failed: 0 };
}

const NAMES: RegExp[] = [
  /^\s*✖ (.+?) \([\d.]+ms\)/gm, // node, spec
  /^\s*not ok \d+ - (.+?)(?: # .*)?$/gm, // node, tap
  /^(?:FAIL|ERROR): (\S+ \([^)]*\))/gm, // unittest
  /^(?:FAILED|ERROR) (\S+::.+?)(?: - .*)?$/gm, // pytest
  /^test (.+?) \.\.\. FAILED$/gm, // cargo
  /^\s*--- FAIL: (\S+)/gm, // go
  /^\s*● (.+)$/gm, // jest
  /^\s*(?:×|✗) (.+?)(?: \d+ ?ms)?$/gm, // vitest
  /^(\S+?)(?:\(\d+,\d+\)|:\d+:\d+)(?: -|:) (error TS\d+: .+)$/gm, // tsc, without the line, which moves
];
/** Enough to compare two whole lists of failures. */
const MAX_NAMES = 2000;

function lineFor(text: string, { passed, failed }: Counts): string {
  const tests = (n: number) => n + (n === 1 ? " test" : " tests");
  if (failed) return passed === null ? tests(failed) + " failed" : `${failed} of ${tests(passed + failed)} failed`;
  if (failed === 0) return passed === null ? "Tests passed" : passed === 0 ? "No tests ran" : tests(passed) + " passed";
  return text.trim().split("\n").at(-1)?.trim().slice(0, 120) || "No output";
}

export function summarize(output: string): Summary {
  const text = output.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "");
  const counts = node(text) ?? cargo(text) ?? pytest(text) ?? unittest(text) ?? jest(text) ?? go(text) ?? { passed: null, failed: null };
  const names = NAMES.flatMap((re) => all(text, re).map((m) => m.slice(1).join(" ").trim()));
  return { ...counts, names: [...new Set(names)].slice(0, MAX_NAMES), line: lineFor(text, counts) };
}
