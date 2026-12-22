// Asks the Rattle core (core/rattle/src/main.rt) how a turn ended and whether an approved command
// may run. The mirror below answers the same questions from the same text when the binary cannot.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type Word =
  | "STOPPED" | "ANSWERED" | "CHECKED" | "CHECK_FAILED" | "VERIFIED"
  | "FAILED" | "FAILED_BEFORE" | "UNCHECKED" | "BAD_FACTS";

export type Facts = {
  start: string;
  end: string;
  files?: number;
  stopped?: string | null;
  checks?: { before: string; after: string; exit: number | null; by: "agent" | "stolos"; command: string }[];
  before?: { exit: number | null } | null;
  outside?: number;
};

export type Source = "rattle" | "ts";
type Answer = { word: string; line: string };

const WORDS: readonly string[] = [
  "STOPPED", "ANSWERED", "CHECKED", "CHECK_FAILED", "VERIFIED",
  "FAILED", "FAILED_BEFORE", "UNCHECKED", "BAD_FACTS",
];
const DOOR_WORDS: readonly string[] = ["RUN", "HOLD"];

const encode = (text: string): string =>
  [...Buffer.from(text, "utf8")]
    .map((b) => (b > 32 && b < 127 && b !== 37 ? String.fromCharCode(b) : "%" + b.toString(16).padStart(2, "0")))
    .join("");

const exitText = (exit: number | null): string => (exit === null ? "-" : String(exit));

export function factsText(f: Facts): string {
  const lines = ["stolos-facts 1", "start " + encode(f.start), "end " + encode(f.end)];
  if (f.files !== undefined) lines.push("files " + f.files);
  if (f.stopped) lines.push("stopped " + encode(f.stopped));
  for (const c of f.checks ?? []) {
    lines.push(["check", encode(c.before), encode(c.after), exitText(c.exit), c.by, encode(c.command)].join(" "));
  }
  if (f.before) lines.push("before " + exitText(f.before.exit));
  if (f.outside !== undefined) lines.push("outside " + f.outside);
  return lines.join("\n") + "\n";
}

const sha = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");

export function doorText(command: string, yes: string[], used: string[]): string {
  const lines = ["stolos-door 1", "command " + sha(command)];
  for (const c of yes) lines.push("yes " + sha(c));
  for (const c of used) lines.push("used " + sha(c));
  return lines.join("\n") + "\n";
}

const UNREADABLE: Answer = { word: "BAD_FACTS", line: "The record of this turn could not be read, so nothing is confirmed." };
const PRINTABLE = /^[!-~]+$/;
const NUMBER = /^[0-9]{1,9}$/;
const EXIT = /^(-|[0-9]{1,9})$/;
const HASH = /^[0-9a-f]{64}$/;

function mirrorDoor(lines: string[]): Answer {
  let wanted: string | null = null;
  let balance = 0;
  let bad = false;
  for (const line of lines) {
    if (!line) continue;
    const f = line.split(" ");
    if (f.length !== 2 || !HASH.test(f[1])) bad = true;
    else if (wanted === null) {
      if (f[0] === "command") wanted = f[1];
      else bad = true;
    } else if (f[0] === "yes") balance += f[1] === wanted ? 1 : 0;
    else if (f[0] === "used") balance -= f[1] === wanted ? 1 : 0;
    else bad = true;
  }
  return !bad && wanted !== null && balance > 0
    ? { word: "RUN", line: "You said yes to this exact command, and it may run once." }
    : { word: "HOLD", line: "There is no unused yes for this exact command." };
}

const VALID: Record<string, (v: string) => boolean> = {
  start: () => true,
  end: () => true,
  stopped: () => true,
  files: (v) => NUMBER.test(v),
  outside: (v) => NUMBER.test(v),
  before: (v) => EXIT.test(v),
};

function mirrorFacts(lines: string[]): Answer {
  const one = new Map<string, string>();
  const checks: { after: string; passed: boolean }[] = [];
  let bad = false;
  for (const line of lines) {
    if (!line) continue;
    const f = line.split(" ");
    if (!f.every((t) => PRINTABLE.test(t))) bad = true;
    const [key, value] = f;
    if (key === "check" && f.length === 6) {
      if (EXIT.test(f[3]) && (f[4] === "agent" || f[4] === "stolos")) checks.push({ after: f[2], passed: f[3] === "0" });
      else bad = true;
    } else if (f.length === 2 && Object.hasOwn(VALID, key) && !one.has(key) && VALID[key](value)) {
      one.set(key, value);
    } else bad = true;
  }
  const start = one.get("start");
  const end = one.get("end");
  if (bad || start === undefined || end === undefined) return UNREADABLE;

  const outside = Number(one.get("outside") ?? 0);
  const ran = outside === 0 ? "" : `; ${outside} command${outside === 1 ? "" : "s"} you approved ran outside the box`;
  const say = (word: Word, sentence: string): Answer => ({ word, line: sentence + ran + "." });
  if (one.has("stopped")) return say("STOPPED", "This was stopped before it finished, so nothing is confirmed");

  const passed = checks.findLast((c) => c.after === end)?.passed;
  const same = start === end;
  if (passed === undefined) {
    if (same) return say("ANSWERED", "Answered without changing any files");
    const files = one.get("files");
    if (files === undefined) return say("UNCHECKED", "Files changed and no check has run on them yet");
    const n = Number(files);
    return say("UNCHECKED", n === 1 ? "1 file changed and no check has run on it yet" : `${n} files changed and no check has run on them yet`);
  }
  if (same) {
    return passed
      ? say("CHECKED", "No files changed, and the check passed")
      : say("CHECK_FAILED", "No files changed, and the check did not pass");
  }
  if (passed) {
    return say("VERIFIED", "The changes were checked and the check passed");
  }
  const before = one.get("before");
  return before !== undefined && before !== "0"
    ? say("FAILED_BEFORE", "The check did not pass, and it was not passing before this turn either")
    : say("FAILED", "The check did not pass on the changed files");
}

/** The TypeScript reading of a fact or door file. Must answer exactly like the binary. */
export function mirror(text: string): Answer {
  const lines = text.split("\n");
  const head = lines.shift();
  if (head === "stolos-facts 1") return mirrorFacts(lines);
  if (head === "stolos-door 1") return mirrorDoor(lines);
  return UNREADABLE;
}

const corePath = (): string =>
  process.env.STOLOS_CORE || path.resolve(import.meta.dirname, "../../core/build/stolos-core");

let hashed: { key: string; hash: string } | null = null;

function binaryHash(file: string): string {
  const stat = fs.statSync(file);
  const key = `${file}:${stat.ino}:${stat.size}:${stat.mtimeMs}`;
  if (hashed?.key !== key) hashed = { key, hash: sha(fs.readFileSync(file)) };
  return hashed.hash;
}

/** Runs the binary on this text. Null when it is missing, fails or says something unknown. */
export async function askCore(text: string, words: readonly string[]): Promise<(Answer & { hash: string }) | null> {
  let dir: string | null = null;
  try {
    const binary = corePath();
    const hash = binaryHash(binary);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-core-"));
    const file = path.join(dir, "facts");
    fs.writeFileSync(file, text, { mode: 0o600 });
    const out = await new Promise<string>((resolve, reject) => {
      execFile(binary, [file], { timeout: 3000, killSignal: "SIGKILL", encoding: "utf8" }, (error, stdout) =>
        error ? reject(error) : resolve(stdout),
      );
    });
    const [word, line] = out.split("\n");
    return words.includes(word) && line ? { word, line, hash } : null;
  } catch {
    return null;
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function verdict(facts: Facts): Promise<{ word: Word; line: string; source: Source; hash?: string }> {
  const text = factsText(facts);
  const core = await askCore(text, WORDS);
  if (core) return { word: core.word as Word, line: core.line, source: "rattle", hash: core.hash };
  const { word, line } = mirror(text);
  return { word: word as Word, line, source: "ts" };
}

/** `yes` and `used` are the exact command texts he approved and that have already run. */
export async function doorOpen(command: string, yes: string[], used: string[]): Promise<{ run: boolean; source: Source; hash?: string }> {
  const text = doorText(command, yes, used);
  const core = await askCore(text, DOOR_WORDS);
  if (core) return { run: core.word === "RUN", source: "rattle", hash: core.hash };
  return { run: mirror(text).word === "RUN", source: "ts" };
}
