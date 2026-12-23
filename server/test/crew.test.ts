// Helpers only where the app decides: solo by default, a fresh reviewer for a big job, a split only for a true list.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fillFolder, folderOf } from "../src/claude/folder.ts";
import { useClaude } from "./claude-kit.ts";
import { bigJob, reviewRequest, separateParts, splitRequest } from "../src/run/crew.ts";
import { PROFILES } from "../src/run/prompt.ts";
import { fixture, goodEdit, skip } from "./run-harness.ts";
import type { FileChange } from "../src/snapshots.ts";

const file = (name: string, added: number): FileChange => ({ path: name, status: "changed", added, removed: 0, binary: false, size: added * 20 });

test("a reviewer is due only for a big job, only when the measurement switch is on", () => {
  const old = process.env.FLEET_IDE_HELPERS;
  try {
    delete process.env.FLEET_IDE_HELPERS;
    assert.equal(bigJob([file("a.ts", 5)]), false);
    assert.equal(bigJob([file("a.ts", 30), file("b.ts", 20), file("c.ts", 10)]), true);
    assert.equal(bigJob([file("a.ts", 60)]), true);
    assert.equal(reviewRequest([file("a.ts", 40), file("b.ts", 30)]), null, "solo by default");
    process.env.FLEET_IDE_HELPERS = "auto";
    assert.equal(reviewRequest([file("a.ts", 59)]), null);
    const ask = reviewRequest([file("a.ts", 40), file("b.ts", 30)])!;
    assert.match(ask, /fresh reviewer helper now/);
    assert.match(ask, /use the reviewer role/);
    assert.match(ask, /Start no other helper/);
    assert.match(ask, /a\.ts, b\.ts/);
  } finally {
    if (old === undefined) delete process.env.FLEET_IDE_HELPERS;
    else process.env.FLEET_IDE_HELPERS = old;
  }
});

test("a split is due only when the request itself lists three separate parts", () => {
  const old = process.env.FLEET_IDE_HELPERS;
  try {
    delete process.env.FLEET_IDE_HELPERS;
    const list = "Please do these:\n1. Fix the named pipe hang in the reader.\n2. Make writes atomic and keep the mode.\n3. Save the snapshot when the write runs.";
    assert.deepEqual(separateParts("fix the pipe hang, the half-written file, and undo"), []);
    assert.deepEqual(separateParts("1. short\n2. short\n3. short"), []);
    assert.equal(splitRequest(list), null, "solo by default");
    process.env.FLEET_IDE_HELPERS = "auto";
    assert.equal(separateParts(list).length, 3);
    assert.match(splitRequest(list)!, /3 separate parts.*Split them across builder helpers/);
    const inline = "1) Fix the named pipe hang in the reader. 2) Make writes atomic and keep the mode. 3) Save the snapshot when the write runs.";
    assert.equal(separateParts(inline).length, 3);
  } finally {
    if (old === undefined) delete process.env.FLEET_IDE_HELPERS;
    else process.env.FLEET_IDE_HELPERS = old;
  }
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

test("a big job stays solo by default, and the measurement switch sends the review message once", { skip }, async (t) => {
  const old = process.env.FLEET_IDE_HELPERS;
  t.after(() => {
    if (old === undefined) delete process.env.FLEET_IDE_HELPERS;
    else process.env.FLEET_IDE_HELPERS = old;
  });
  delete process.env.FLEET_IDE_HELPERS;
  const f = await fixture(t);
  const three = [{ write: ["a.js", "export const a = 1;\n"] }, { write: ["b.js", "export const b = 2;\n"] }, { write: ["c.js", "export const c = 3;\n"] }];
  await f.go({ do: three });
  assert.equal(f.notes("prompt").length, 1, "solo by default");
  assert.equal(f.of("helper").length, 0);

  process.env.FLEET_IDE_HELPERS = "auto";
  await f.go({ do: [{ write: ["d.js", "export const d = 4;\n"] }, { write: ["e.js", "export const e = 5;\n"] }, { write: ["f.js", "export const f = 6;\n"] }], then: [[{ helper: { name: "Review", profile: "reviewer", task: "check it", output: "No gaps." } }, { say: "Reviewed." }]] });
  assert.equal(f.notes("prompt").length, 3);
  assert.match(f.notes("prompt")[2].text, /\[Stolos, not the user\] This is a big job/);
  assert.match(f.notes("prompt")[2].text, /use the reviewer role/);
  assert.equal(f.of("helper").at(-1).role, "reviewer");

  await f.go({ do: [goodEdit] });
  assert.equal(f.notes("prompt").length, 4, "a small job stays solo");

  await f.runs.prompt(f.id, "Please do these:\n1. Fix the named pipe hang in the reader.\n2. Make writes atomic and keep the mode.\n3. Save the snapshot when the write runs.");
  await f.until(() => f.of("turn.ended").length === 4, "split turn end");
  const blocks = f.notes("prompt").at(-1).blocks.join("\n");
  assert.match(blocks, /3 separate parts\. Split them across builder helpers now/);
});
