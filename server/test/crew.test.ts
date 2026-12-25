// Helpers only where the app's measured record says they win: solo by default, a fresh reviewer for a big job,
// a split only for a true list, and neither until the record shows a helper beat solo for that shape.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fillFolder, folderOf } from "../src/claude/folder.ts";
import { useClaude } from "./claude-kit.ts";
import { BIG, SEPARATE, bigJob, rememberTurn, reviewRequest, separateParts, splitRequest } from "../src/run/crew.ts";
import { LEGACY_MODEL, helperAllowed, helperBeatsSolo, loadRecord, recordFile, rememberRun } from "../src/run/helper-record.ts";
import { PROFILES } from "../src/run/prompt.ts";
import { fixture, goodEdit, skip } from "./run-harness.ts";
import type { FileChange } from "../src/snapshots.ts";

const file = (name: string, added: number): FileChange => ({ path: name, status: "changed", added, removed: 0, binary: false, size: added * 20 });
const tempDir = (t: { after: (fn: () => unknown) => void }): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-crew-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
/** Show the record three wins for the helper and three losses for solo. */
const helperWins = (dir: string, shape: string, modelKey?: string) => {
  for (let i = 0; i < 3; i++) rememberRun(dir, shape, "solo", i === 0, 100, modelKey);
  for (let i = 0; i < 3; i++) rememberRun(dir, shape, "helper", true, 10, modelKey);
};

test("a reviewer is due only for a big job whose measured record shows a helper beat solo", (t) => {
  const dir = tempDir(t);
  const files = [file("a.ts", 40), file("b.ts", 30)];
  assert.equal(bigJob([file("a.ts", 5)]), false);
  assert.equal(bigJob([file("a.ts", 30), file("b.ts", 20), file("c.ts", 10)]), true);
  assert.equal(bigJob([file("a.ts", 60)]), true);
  assert.equal(reviewRequest(files, dir), null, "no record: solo");
  assert.equal(reviewRequest([file("a.ts", 59)], (helperWins(dir, BIG), dir)), null, "small job stays solo");

  const ask = reviewRequest(files, dir)!;
  assert.match(ask, /fresh reviewer helper now/);
  assert.match(ask, /strictly this turn's changed files/);
  assert.match(ask, /without scanning untouched code/);
  assert.match(ask, /use the reviewer role/);
  assert.match(ask, /Start no other helper/);
  assert.match(ask, /a\.ts, b\.ts/);

  // A tie, too few runs, or a slower helper keeps solo.
  for (const shape of [BIG]) {
    const few = tempDir(t);
    rememberRun(few, shape, "solo", false, 100);
    rememberRun(few, shape, "helper", true, 80);
    rememberRun(few, shape, "helper", true, 80);
    assert.equal(reviewRequest(files, few), null, "needs at least three measured runs on each side");
  }
  const tie = tempDir(t);
  for (let i = 0; i < 3; i++) rememberRun(tie, BIG, "solo", i < 2, 100);
  for (let i = 0; i < 3; i++) rememberRun(tie, BIG, "helper", i < 2, 100);
  assert.equal(reviewRequest(files, tie), null, "equal right rate stays solo");
  const slow = tempDir(t);
  for (let i = 0; i < 3; i++) rememberRun(slow, BIG, "solo", i === 0, 100);
  for (let i = 0; i < 3; i++) rememberRun(slow, BIG, "helper", true, 200);
  assert.equal(reviewRequest(files, slow), null, "more right but slower does not beat solo");
});

test("a split is due only when the request lists three separate parts and the record shows a helper won", (t) => {
  const dir = tempDir(t);
  const list = "Please do these:\n1. Fix the named pipe hang in the reader.\n2. Make writes atomic and keep the mode.\n3. Save the snapshot when the write runs.";
  assert.deepEqual(separateParts("fix the pipe hang, the half-written file, and undo"), []);
  assert.deepEqual(separateParts("1. short\n2. short\n3. short"), []);
  assert.equal(splitRequest(list, dir), null, "no record: solo");
  assert.equal(separateParts(list).length, 3);
  helperWins(dir, SEPARATE);
  assert.match(splitRequest(list, dir)!, /3 separate parts.*Split them across builder helpers/);
  const inline = "1) Fix the named pipe hang in the reader. 2) Make writes atomic and keep the mode. 3) Save the snapshot when the write runs.";
  assert.equal(separateParts(inline).length, 3);
  assert.equal(splitRequest(inline, dir)!.length > 0, true);
});

test("the measured record survives a restart, starts with a new project, and bad files keep solo", (t) => {
  const dir = tempDir(t);
  helperWins(dir, BIG);
  assert.equal(helperAllowed(dir, BIG), true);
  assert.equal(helperAllowed("", BIG), false, "no data folder keeps solo");
  // A new app process on the same data folder reads the same record; no project name is in it.
  const raw = JSON.parse(fs.readFileSync(recordFile(dir), "utf8"));
  assert.equal(raw.version, 2);
  assert.deepEqual(Object.keys(raw.models.default), [BIG]);
  assert.equal(raw.models.default[BIG].helper.right, 3);
  assert.equal(loadRecord(dir).models.default[BIG].solo.runs, 3);
  assert.equal(fs.statSync(recordFile(dir)).mode & 0o777, 0o600);

  // A broken record is not trusted, and the next run moves it aside instead of overwriting it.
  fs.writeFileSync(recordFile(dir), "{not json");
  assert.equal(helperAllowed(dir, BIG), false);
  assert.deepEqual(loadRecord(dir).models, {});
  rememberRun(dir, BIG, "solo", true, 12);
  assert.equal(loadRecord(dir).models.default[BIG].solo.runs, 1);
  assert.equal(fs.readdirSync(dir).filter((name) => name.startsWith("helper-record.json.corrupt-")).length, 1);
});

test("v1 helper records migrate into legacy/unknown and never leak across models", (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(
    recordFile(dir),
    JSON.stringify({
      version: 1,
      shapes: { [BIG]: { solo: { runs: 3, right: 0, seconds: 300 }, helper: { runs: 3, right: 3, seconds: 30 } } },
    }),
  );
  const migrated = loadRecord(dir);
  assert.equal(migrated.version, 2);
  assert.equal(helperBeatsSolo(migrated, BIG, LEGACY_MODEL), true);
  assert.equal(helperAllowed(dir, BIG, "opencode-go/model-a"), false, "legacy counts do not enable a named model");
  assert.equal(helperAllowed(dir, BIG), false, "legacy counts do not enable default bucket");

  helperWins(dir, BIG, "opencode-go/model-a");
  assert.equal(helperAllowed(dir, BIG, "opencode-go/model-a"), true);
  assert.equal(helperAllowed(dir, BIG, "opencode-go/model-b"), false, "models stay isolated");
  assert.equal(loadRecord(dir).models[LEGACY_MODEL][BIG].helper.right, 3, "legacy bucket preserved after write");
});

test("a finished turn is tallied under each shape it had, with its side and result", (t) => {
  const dir = tempDir(t);
  const files = [file("a.ts", 40), file("b.ts", 30)];
  rememberTurn(dir, { message: "fix the pipe", files, helper: false, word: "VERIFIED", seconds: 50, modelKey: "opencode-go/test" });
  rememberTurn(dir, { message: "1. Fix the named pipe hang in the reader.\n2. Make writes atomic and keep the mode.\n3. Save the snapshot when the write runs.", files, helper: true, word: "FAILED", seconds: 30, modelKey: "opencode-go/test" });
  const rec = loadRecord(dir);
  assert.deepEqual(rec.models["opencode-go/test"][BIG], { solo: { runs: 1, right: 1, seconds: 50 }, helper: { runs: 1, right: 0, seconds: 30 } });
  assert.deepEqual(rec.models["opencode-go/test"][SEPARATE], { solo: { runs: 0, right: 0, seconds: 0 }, helper: { runs: 1, right: 0, seconds: 30 } });
});

test("read-only helper roles lose shell and edits, and say so", () => {
  for (const name of ["scout", "reviewer"] as const) {
    const role = PROFILES[name];
    assert.deepEqual(role.tools, ["read_file", "glob_files", "grep_files"]);
    assert.match(role.description, /cannot run commands or edit/);
    assert.match(role.prompt, /cannot run commands, tests or edit files/);
  }
  assert.equal(PROFILES.builder.tools, undefined);
});

test("Claude's read-only helpers get only Read, never Bash", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-crew-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  useClaude(t, { CLAUDE_CONFIG_DIR: dir });
  const at = folderOf(path.join(dir, "data"), "run");
  fillFolder(at, { boxed: false, ask: false, rules: null, skills: new Map(), prompt: "", env: [] });
  const agent = (name: string) => fs.readFileSync(path.join(at.config, "agents", name + ".md"), "utf8");
  for (const name of ["scout", "reviewer"]) {
    const text = agent(name);
    assert.match(text, /^tools: Read$/m, name);
    assert.doesNotMatch(text, /Bash/, name);
  }
  const builder = agent("builder");
  assert.doesNotMatch(builder, /^tools:/m);
  assert.match(builder, /disallowedTools: mcp__stolos__plan, mcp__stolos__note/);
});

test("a big job stays solo by default, joins a helper only when the record says it wins, and records the result", { skip }, async (t) => {
  const f = await fixture(t);
  const three = [{ write: ["a.js", "export const a = 1;\n"] }, { write: ["b.js", "export const b = 2;\n"] }, { write: ["c.js", "export const c = 3;\n"] }];
  await f.go({ do: three });
  assert.equal(f.notes("prompt").length, 1, "solo by default");
  assert.equal(f.of("helper").length, 0);
  assert.equal(loadRecord(f.data).models.default[BIG].solo.runs, 1, "the solo turn is in the measured record");

  helperWins(f.data, BIG);
  await f.go({ do: [{ write: ["d.js", "export const d = 4;\n"] }, { write: ["e.js", "export const e = 5;\n"] }, { write: ["f.js", "export const f = 6;\n"] }], then: [[{ helper: { name: "Review", profile: "reviewer", task: "check it", output: "No gaps." } }, { say: "Reviewed." }]] });
  assert.equal(f.notes("prompt").length, 3);
  assert.match(f.notes("prompt")[2].text, /\[Stolos, not the user\] This is a big job/);
  assert.match(f.notes("prompt")[2].text, /use the reviewer role/);
  assert.equal(f.of("helper").at(-1).role, "reviewer");
  assert.equal(loadRecord(f.data).models.default[BIG].helper.runs, 4, "the helper turn is tallied as a helper run");

  await f.go({ do: [goodEdit] });
  assert.equal(f.notes("prompt").length, 4, "a small job stays solo");

  await f.runs.prompt(f.id, "Please do these:\n1. Fix the named pipe hang in the reader.\n2. Make writes atomic and keep the mode.\n3. Save the snapshot when the write runs.");
  await f.until(() => f.of("turn.ended").length === 4, "split turn end");
  assert.doesNotMatch(f.notes("prompt").at(-1).blocks.join("\n"), /Split them across builder helpers/, "no split without a winning record");

  helperWins(f.data, SEPARATE);
  await f.runs.prompt(f.id, "Please do these:\n1. Fix the named pipe hang in the reader.\n2. Make writes atomic and keep the mode.\n3. Save the snapshot when the write runs.");
  await f.until(() => f.of("turn.ended").length === 5, "second split turn end");
  const blocks = f.notes("prompt").at(-1).blocks.join("\n");
  assert.match(blocks, /3 separate parts\. Split them across builder helpers now/);
});
