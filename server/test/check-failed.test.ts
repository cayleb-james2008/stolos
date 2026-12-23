// A failing project check never becomes "Done and checked", and a check is not repeated in a loop.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fixture, skip, good, bulk } from "./run-harness.ts";

const PIL = "printf \"Traceback (most recent call last):\\n  File \\\"tools/verify.py\\\", line 3, in <module>\\n    from PIL import Image\\nModuleNotFoundError: No module named 'PIL'\\n\" >&2; exit 1";
const goodEdit = { write: ["value.js", good + bulk] };

async function project(t: any) {
  const f = await fixture(t);
  f.put("package.json", JSON.stringify({ type: "module" }));
  fs.mkdirSync(f.project + "/tools", { recursive: true });
  f.put("tools/verify.sh", PIL);
  return f;
}

const done = (f: any, command?: string) => f.of("check").filter((c: any) => c.when === "after" && c.state !== "running" && (!command || c.command === command));

test("a verify.sh that cannot run here is never covered up by a smaller check that passed after it", { skip }, async (t) => {
  const f = await project(t);
  const { result } = await f.go({ do: [goodEdit, { door: ["check", { command: "bash tools/verify.sh" }] }, { sh: "node --check value.js" }] });
  assert.equal(result.word, "FAILED", result.line);
  assert.match(result.reason, /bash tools\/verify\.sh/);
  assert.match(result.reason, /could not run in Stolos/);
  assert.match(result.reason, /PIL/);
  assert.match(result.reason, /pip install --user pillow/);
  assert.doesNotMatch(result.reason, /was failing before/);
  const checks = done(f, "bash tools/verify.sh").map((c: any) => [c.by, c.state, c.line]);
  assert.equal(checks.length, 1, JSON.stringify(checks));
  assert.deepEqual([checks[0][0], checks[0][1]], ["agent", "missing"]);
  assert.match(checks[0][2], /Python module 'PIL' is missing/);
});

test("a smaller check that passed before an unrunnable verify.sh does not prove it either", { skip }, async (t) => {
  const f = await project(t);
  const { result } = await f.go({ do: [goodEdit, { sh: "node --check value.js" }, { door: ["check", { command: "bash tools/verify.sh" }] }] });
  assert.equal(result.word, "FAILED", result.line);
  assert.match(result.reason, /could not run in Stolos/);
  assert.match(result.reason, /PIL/);
});

test("Stolos runs the project's verify script itself when the agent only ran a lint", { skip }, async (t) => {
  const f = await project(t);
  const { result } = await f.go({ do: [goodEdit, { sh: "node --check value.js" }] });
  assert.equal(result.word, "FAILED", result.line);
  assert.match(result.reason, /bash tools\/verify\.sh/);
  assert.match(result.reason, /could not run in Stolos/);
  assert.match(result.reason, /PIL/);
  assert.deepEqual(done(f, "bash tools/verify.sh").map((c: any) => [c.by, c.state]), [["stolos", "missing"]]);
});

test("a verify script that cannot run here is not covered up by a lint", { skip }, async (t) => {
  const f = await project(t);
  f.put("tools/verify.sh", "no-such-verifier-xyz --all\nexit 1\n");
  const { result } = await f.go({ do: [goodEdit, { sh: "node --check value.js" }] });
  assert.equal(result.word, "FAILED", result.line);
  assert.match(result.reason, /no-such-verifier-xyz is not installed here/);
});

test("a piped verify check is run bare again and still fails the result", { skip }, async (t) => {
  const f = await project(t);
  const { result } = await f.go({ do: [goodEdit, { sh: "bash tools/verify.sh | tail -5" }] });
  assert.equal(result.word, "FAILED", result.line);
  assert.match(result.reason, /could not run in Stolos/);
  assert.match(result.reason, /PIL/);
  assert.deepEqual(done(f, "bash tools/verify.sh").map((c: any) => [c.by, c.state]), [["stolos", "missing"]]);
});

test("the same unrunnable check asked again is not run again, and says so plainly", { skip }, async (t) => {
  const f = await project(t);
  const { result } = await f.go({ do: [
    goodEdit,
    { door: ["check", { command: "bash tools/verify.sh" }] },
    { door: ["check", { command: "bash tools/verify.sh" }] },
  ] });
  const [first, second] = f.notes("door").map((n: any) => n.answer);
  assert.match(first, /Nothing was checked: Python module 'PIL' is missing/);
  assert.match(first, /pip install --user pillow/);
  assert.match(second, /do not ask for it again/i);
  assert.doesNotMatch(second, /Full output/);
  assert.equal(done(f, "bash tools/verify.sh").filter((c: any) => c.by === "agent").length, 1, "the agent's check ran once");
  assert.equal(result.word, "FAILED", result.line);
  assert.match(result.reason, /could not run in Stolos/);
});

test("a check that cannot run here is not asked to run again", { skip }, async (t) => {
  const f = await fixture(t);
  f.put("package.json", JSON.stringify({ type: "module" }));
  f.put("value.test.js", "");
  const { result } = await f.go({ do: [
    goodEdit,
    { door: ["check", { command: "npm run lint" }] },
    { door: ["check", { command: "npm run lint" }] },
  ] });
  const [first, second] = f.notes("door").map((n: any) => n.answer);
  assert.match(first, /Nothing was checked: this project has no "lint" script/);
  assert.match(second, /cannot run on this computer, so do not ask for it again/);
  assert.equal(f.of("check").filter((c: any) => c.command === "npm run lint" && c.state !== "running").length, 1);
  assert.equal(result.word, "UNCHECKED", result.line);
});

test("a shell check that keeps failing the same way gets one word from Stolos to stop", { skip }, async (t) => {
  const f = await project(t);
  const { result } = await f.go({ do: [goodEdit, { sh: "bash tools/verify.sh" }, { sh: "bash tools/verify.sh" }, { sh: "bash tools/verify.sh" }] });
  const nudges = f.notes("steer").map((n: any) => String(n.text)).filter((text: string) => /already failed the same way/.test(text));
  assert.equal(nudges.length, 1, "told once");
  assert.match(nudges[0], /bash tools\/verify\.sh/);
  assert.equal(result.word, "FAILED", result.line);
  assert.match(result.reason, /could not run in Stolos/);
});
