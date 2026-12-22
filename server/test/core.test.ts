import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { askCore, doorOpen, doorText, factsText, mirror, verdict, type Facts, type Word } from "../src/verdict.ts";

const binary = process.env.STOLOS_CORE || path.resolve(import.meta.dirname, "../../core/build/stolos-core");
const skip = fs.existsSync(binary) ? false : `no core binary at ${binary} (npm run core:build)`;
const ALL = ["STOPPED", "ANSWERED", "CHECKED", "CHECK_FAILED", "VERIFIED", "FAILED", "FAILED_BEFORE", "UNCHECKED", "BAD_FACTS", "RUN", "HOLD"];

const check = (after: string, exit: number | null) => ({ before: "a", after, exit, by: "stolos" as const, command: "npm test" });
const changed: Facts = { start: "a", end: "b" };
const same: Facts = { start: "a", end: "a" };

const table: [string, Facts | string, Word][] = [
  ["stopped wins over a passing check", { ...changed, stopped: "cancelled", checks: [check("b", 0)] }, "STOPPED"],
  ["nothing changed, no check", same, "ANSWERED"],
  ["a check of other files says nothing", { ...same, checks: [check("b", 0)] }, "ANSWERED"],
  ["nothing changed, check passed", { ...same, checks: [check("a", 0)] }, "CHECKED"],
  ["nothing changed, check failed", { ...same, checks: [check("a", 1)] }, "CHECK_FAILED"],
  ["nothing changed, check timed out", { ...same, checks: [check("a", null)] }, "CHECK_FAILED"],
  ["changed and passed", { ...changed, checks: [check("b", 0)] }, "VERIFIED"],
  ["the last check on these files wins", { ...changed, checks: [check("b", 1), check("b", 0), check("c", 1)] }, "VERIFIED"],
  ["failed", { ...changed, checks: [check("b", 0), check("b", 2)] }, "FAILED"],
  ["failed, passed before", { ...changed, checks: [check("b", 1)], before: { exit: 0 } }, "FAILED"],
  ["timed out", { ...changed, checks: [check("b", null)] }, "FAILED"],
  ["failed before too", { ...changed, checks: [check("b", 1)], before: { exit: 1 } }, "FAILED_BEFORE"],
  ["did not finish before", { ...changed, checks: [check("b", 1)], before: { exit: null } }, "FAILED_BEFORE"],
  ["changed, no check", changed, "UNCHECKED"],
  ["passed, then edited again", { ...changed, checks: [check("c", 0)] }, "UNCHECKED"],
  ["no header", "start a\nend b\n", "BAD_FACTS"],
  ["empty file", "", "BAD_FACTS"],
  ["no start", "stolos-facts 1\nend b\n", "BAD_FACTS"],
  ["no end", "stolos-facts 1\nstart a\n", "BAD_FACTS"],
  ["two ends", "stolos-facts 1\nstart a\nend b\nend a\n", "BAD_FACTS"],
  ["unknown line", "stolos-facts 1\nstart a\nend b\nverified yes\n", "BAD_FACTS"],
  ["short check line", "stolos-facts 1\nstart a\nend b\ncheck a b 0 stolos\n", "BAD_FACTS"],
  ["command with a space", "stolos-facts 1\nstart a\nend b\ncheck a b 0 stolos npm test\n", "BAD_FACTS"],
  ["signed exit", "stolos-facts 1\nstart a\nend b\ncheck a b -1 stolos x\n", "BAD_FACTS"],
  ["unknown runner", "stolos-facts 1\nstart a\nend b\ncheck a b 0 model x\n", "BAD_FACTS"],
  ["unknown key with one value", "stolos-facts 1\nstart a\nend b\nreview clean\n", "BAD_FACTS"],
  ["carriage return", "stolos-facts 1\nstart a\r\nend b\n", "BAD_FACTS"],
  ["huge number", "stolos-facts 1\nstart a\nend b\nfiles 99999999999999999999\n", "BAD_FACTS"],
  ["bytes outside ASCII", "stolos-facts 1\nstart a\nend é\n", "BAD_FACTS"],
];

test("every verdict row, in the binary and in the mirror", { skip }, async () => {
  for (const [name, input, word] of table) {
    const text = typeof input === "string" ? input : factsText(input);
    const core = await askCore(text, ALL);
    assert.ok(core, name + ": the binary did not answer");
    assert.equal(core.word, word, name);
    assert.deepEqual(mirror(text), { word: core.word, line: core.line }, name);
  }
});

test("sentences a person can read", async () => {
  assert.equal((await verdict({ ...changed, files: 3 })).line, "3 files changed and no check has run on them yet.");
  assert.equal((await verdict({ ...changed, files: 1 })).line, "1 file changed and no check has run on it yet.");
  assert.equal(
    (await verdict({ ...changed, checks: [check("b", 0)], outside: 2 })).line,
    "The changes were checked and the check passed; 2 commands you approved ran outside the box.",
  );
});

test("command text cannot add facts", async () => {
  const command = "x\nbefore 1\nstopped now %20 é";
  const facts: Facts = { ...changed, checks: [{ ...check("b", 0), command }] };
  assert.match(factsText(facts), /^[\n -~]+$/);
  assert.equal((await verdict(facts)).word, "VERIFIED");
});

test("one yes, one run", async () => {
  const want = "make demo";
  const rows: [string, string[], string[], boolean][] = [
    ["never asked", [], [], false],
    ["one yes", [want], [], true],
    ["spent", [want], [want], false],
    ["a second yes", [want, want], [want], true],
    ["another command", ["make demo2"], [], false],
    ["one space more", [want + " "], [], false],
    ["use of another command does not spend it", [want], ["ls"], true],
  ];
  for (const [name, yes, used, run] of rows) {
    const got = await doorOpen(want, yes, used);
    assert.equal(got.run, run, name);
    assert.equal(mirror(doorText(want, yes, used)).word, run ? "RUN" : "HOLD", name);
    if (!skip) assert.equal(got.source, "rattle", name);
  }
});

test("a missing, broken or talkative binary falls back to the mirror and says so", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "core-fake-"));
  const old = process.env.STOLOS_CORE;
  t.after(() => {
    if (old === undefined) delete process.env.STOLOS_CORE;
    else process.env.STOLOS_CORE = old;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const fakes: Record<string, string | null> = { missing: null, fails: "exit 1", unknown: "echo MAYBE; echo so", hangs: "exec sleep 30" };
  for (const [name, body] of Object.entries(fakes)) {
    process.env.STOLOS_CORE = path.join(dir, name);
    if (body) fs.writeFileSync(process.env.STOLOS_CORE, "#!/bin/sh\n" + body + "\n", { mode: 0o755 });
    const got = await verdict(changed);
    assert.deepEqual([got.word, got.source, got.hash], ["UNCHECKED", "ts", undefined], name);
    assert.equal((await doorOpen("ls", [], [])).run, false, name);
  }
});

/** A small seeded generator, so a failure can be repeated. */
function random(seed: number) {
  return (n: number): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
}

function randomFile(pick: (n: number) => number): string {
  const of = <T>(list: T[]): T => list[pick(list.length)];
  const tree = () => of(["a", "b", "c"]);
  const exit = () => of(["0", "0", "0", "1", "2", "-", "00", "127"]);
  const end = tree();
  const line = () =>
    of([
      () => "start " + tree(),
      () => "end " + tree(),
      () => `check ${tree()} ${of([end, end, tree()])} ${exit()} ${of(["agent", "stolos"])} npm%20test`,
      () => "before " + exit(),
      () => "outside " + of(["0", "1", "4"]),
      () => "files " + of(["0", "1", "12", "007"]),
      () => "stopped cancelled",
    ])();
  const lines = [of(["start a", "start b"]), "end " + end];
  for (let i = pick(7); i > 0; i--) {
    const extra = line();
    const key = extra.split(" ")[0];
    // Mostly one of each, so that well-formed files are common.
    if (key === "check" || !lines.some((l) => l.split(" ")[0] === key) || pick(12) === 0) lines.push(extra);
  }
  const text = ["stolos-facts 1", ...lines].join("\n") + "\n";
  if (pick(8) !== 0) return text;
  const at = pick(text.length);
  return text.slice(0, at) + of(["", " ", "\n", "x", "-", "\t", "%", "9"]) + text.slice(at + pick(3));
}

test("2,000 random fact files: binary and mirror agree, and VERIFIED keeps its promise", { skip }, async () => {
  const pick = random(20261221);
  const seen = new Map<string, number>();
  const files = Array.from({ length: 2000 }, () => randomFile(pick));
  for (let i = 0; i < files.length; i += 40) {
    await Promise.all(
      files.slice(i, i + 40).map(async (text) => {
        const core = await askCore(text, ALL);
        assert.ok(core, "no answer for " + JSON.stringify(text));
        assert.deepEqual({ word: core.word, line: core.line }, mirror(text), JSON.stringify(text));
        seen.set(core.word, (seen.get(core.word) ?? 0) + 1);
        if (core.word !== "VERIFIED") return;
        const lines = text.split("\n").map((l) => l.split(" "));
        const end = lines.find((f) => f[0] === "end")?.[1];
        const last = lines.filter((f) => f[0] === "check" && f[2] === end).at(-1);
        assert.equal(last?.[3], "0", "VERIFIED without a passing check of the final files: " + JSON.stringify(text));
        assert.notEqual(end, lines.find((f) => f[0] === "start")?.[1]);
      }),
    );
  }
  for (const word of ALL.slice(0, 9)) assert.ok(seen.has(word), "the random files never produced " + word);
});

test("random door files: binary and mirror agree", { skip }, async () => {
  const pick = random(7);
  let ran = 0;
  for (let i = 0; i < 200; i++) {
    const cmd = () => ["ls", "pwd"][pick(2)];
    const list = () => Array.from({ length: pick(4) }, cmd);
    let text = doorText(cmd(), list(), list());
    if (pick(6) === 0) {
      const at = pick(text.length);
      text = text.slice(0, at) + "x" + text.slice(at + 1);
    }
    const core = await askCore(text, ALL);
    assert.equal(core?.word, mirror(text).word, JSON.stringify(text));
    if (core?.word === "RUN") ran++;
  }
  assert.ok(ran > 10 && ran < 190, "both answers should be common: " + ran);
});
