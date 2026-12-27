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

test("a reviewer is due by default for a big job, stays on for slower accurate reviews, and stops only if accuracy drops below solo", (t) => {
  const dir = tempDir(t);
  const files = [file("a.ts", 40), file("b.ts", 30)];
  assert.equal(bigJob([file("a.ts", 5)]), false);
  assert.equal(bigJob([file("a.ts", 30), file("b.ts", 20), file("c.ts", 10)]), true);
  assert.equal(bigJob([file("a.ts", 60)]), true);
  assert.equal(reviewRequest([file("a.ts", 59)], dir), null, "small job stays solo");

  const ask = reviewRequest(files, dir)!;
  assert.match(ask, /fresh reviewer helper now/);
  assert.match(ask, /strictly this turn's changed files/);
  assert.match(ask, /without scanning untouched code/);
  assert.match(ask, /use the reviewer role/);
  assert.match(ask, /Start no other helper/);
  assert.match(ask, /a\.ts, b\.ts/);

  // Fewer than three runs on each side, ties, or slower-but-accurate reviews keep helpers enabled.
  const few = tempDir(t);
  rememberRun(few, BIG, "solo", true, 50);
  rememberRun(few, BIG, "helper", false, 80);
  assert.ok(reviewRequest(files, few), "too few runs never disable dynamic review");

  const tie = tempDir(t);
  for (let i = 0; i < 3; i++) rememberRun(tie, BIG, "solo", i < 2, 100);
  for (let i = 0; i < 3; i++) rememberRun(tie, BIG, "helper", i < 2, 100);
  assert.ok(reviewRequest(files, tie), "equal right rate keeps cold review on");

  const slow = tempDir(t);
  for (let i = 0; i < 3; i++) rememberRun(slow, BIG, "solo", i === 0, 100);
  for (let i = 0; i < 3; i++) rememberRun(slow, BIG, "helper", true, 200);
  assert.ok(reviewRequest(files, slow), "slower cold review with higher accuracy stays enabled");

  const worse = tempDir(t);
  for (let i = 0; i < 3; i++) rememberRun(worse, BIG, "solo", true, 100);
  for (let i = 0; i < 3; i++) rememberRun(worse, BIG, "helper", false, 20);
  assert.equal(reviewRequest(files, worse), null, "strictly lower accuracy after 3+ runs disables that shape");
});

test("a split is due when the request lists three separate parts unless measured accuracy dropped below solo", (t) => {
  const dir = tempDir(t);
  const list = "Please do these:\n1. Fix the named pipe hang in the reader.\n2. Make writes atomic and keep the mode.\n3. Save the snapshot when the write runs.";
  assert.deepEqual(separateParts("fix the pipe hang, the half-written file, and undo"), []);
  assert.deepEqual(separateParts("1. short\n2. short\n3. short"), []);
  assert.equal(separateParts(list).length, 3);
  assert.match(splitRequest(list, dir)!, /3 separate parts\. Split them across builder helpers/);
  const inline = "1) Fix the named pipe hang in the reader. 2) Make writes atomic and keep the mode. 3) Save the snapshot when the write runs.";
  assert.equal(separateParts(inline).length, 3);
  assert.equal(splitRequest(inline, dir)!.length > 0, true);
});

test("the measured record survives a restart, starts with a new project, and corrupt files are moved aside", (t) => {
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

  // A broken record is ignored (empty record loaded) and moved aside on the next write instead of lost.
  fs.writeFileSync(recordFile(dir), "{not json");
  assert.deepEqual(loadRecord(dir).models, {});
  assert.equal(helperAllowed(dir, BIG), true);
  rememberRun(dir, BIG, "solo", true, 12);
  assert.equal(loadRecord(dir).models.default[BIG].solo.runs, 1);
  assert.equal(fs.readdirSync(dir).filter((name) => name.startsWith("helper-record.json.corrupt-")).length, 1);
});

test("v1 helper records migrate into legacy/unknown and stay isolated per model", (t) => {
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
  assert.equal(helperBeatsSolo(migrated, BIG, "opencode-go/model-a"), false, "legacy counts stay isolated from named models");

  for (let i = 0; i < 3; i++) rememberRun(dir, BIG, "solo", true, 50, "opencode-go/model-b");
  for (let i = 0; i < 3; i++) rememberRun(dir, BIG, "helper", false, 50, "opencode-go/model-b");
  assert.equal(helperAllowed(dir, BIG, "opencode-go/model-b"), false, "failing model bucket disabled");
  assert.equal(helperAllowed(dir, BIG, "opencode-go/model-a"), true, "other models stay unaffected");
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

test("Claude's read-only helpers get Read, Glob, Grep, never Bash", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-crew-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  useClaude(t, { CLAUDE_CONFIG_DIR: dir });
  const at = folderOf(path.join(dir, "data"), "run");
  fillFolder(at, { boxed: false, ask: false, rules: null, skills: new Map(), prompt: "", env: [] });
  const agent = (name: string) => fs.readFileSync(path.join(at.config, "agents", name + ".md"), "utf8");
  for (const name of ["scout", "reviewer"]) {
    const text = agent(name);
    assert.match(text, /^tools: Read, Glob, Grep$/m, name);
    assert.doesNotMatch(text, /Bash/, name);
  }
  const builder = agent("builder");
  assert.doesNotMatch(builder, /^tools:/m);
  assert.match(builder, /disallowedTools: mcp__stolos__plan, mcp__stolos__note/);
});

test("a big job triggers cold review by default, small jobs stay solo, and multi-part lists trigger builder splits", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({
    do: [{ write: ["a.js", "export const a = 1;\n"] }, { write: ["b.js", "export const b = 2;\n"] }, { write: ["c.js", "export const c = 3;\n"] }],
    then: [[{ helper: { name: "Review", profile: "reviewer", task: "check it", output: "No gaps." } }, { say: "Reviewed." }]],
  });
  assert.equal(f.notes("prompt").length, 2, "big job triggers cold reviewer by default");
  assert.match(f.notes("prompt")[1].text, /\[Stolos, not the user\] This is a big job/);
  assert.match(f.notes("prompt")[1].text, /use the reviewer role/);
  assert.equal(f.of("helper").at(-1).role, "reviewer");
  assert.equal(loadRecord(f.data).models.default[BIG].helper.runs, 1, "the helper turn is tallied as a helper run");

  await f.go({ do: [goodEdit] });
  assert.equal(f.notes("prompt").length, 3, "a small job stays solo");

  await f.runs.prompt(f.id, "Please do these:\n1. Fix the named pipe hang in the reader.\n2. Make writes atomic and keep the mode.\n3. Save the snapshot when the write runs.");
  await f.until(() => f.of("turn.ended").length === 3, "split turn end");
  const blocks = f.notes("prompt").at(-1).blocks.join("\n");
  assert.match(blocks, /3 separate parts\. Split them across builder helpers now/);
});
