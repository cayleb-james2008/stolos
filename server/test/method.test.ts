import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FLEET_METHOD_KERNEL, METHOD_STEPS, buildSystemPrompt, readVaultMemory } from "../src/method.ts";

function withVault<T>(setup: (vault: string) => void, run: (vault: string) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-method-"));
  const prev = process.env.FLEET_IDE_VAULT;
  try {
    setup(dir);
    process.env.FLEET_IDE_VAULT = dir;
    return run(dir);
  } finally {
    if (prev === undefined) delete process.env.FLEET_IDE_VAULT;
    else process.env.FLEET_IDE_VAULT = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("METHOD_STEPS lists the seven Fleet steps with labels and hints", () => {
  assert.deepEqual(
    METHOD_STEPS.map((s) => s.id),
    ["orient", "sharpen", "design", "build", "prove", "review", "compound"],
  );
  assert.deepEqual(
    METHOD_STEPS.map((s) => s.label),
    ["Orient", "Sharpen", "Design", "Build", "Prove", "Review", "Compound"],
  );
  for (const step of METHOD_STEPS) {
    assert.ok(step.hint.length > 20, step.id + " has a useful hint");
    assert.ok(!step.hint.includes("undefined"));
  }
  assert.match(METHOD_STEPS[0].hint, /Project note, glossary, ADRs, code/);
  assert.match(METHOD_STEPS[4].hint, /Receipt: check after the last edit/);
});

test("FLEET_METHOD_KERNEL names all twelve rules and the working conventions", () => {
  for (let n = 1; n <= 12; n++) {
    assert.match(FLEET_METHOD_KERNEL, new RegExp("(^|\\n)" + n + "\\. "), "rule " + n);
  }
  assert.equal((FLEET_METHOD_KERNEL.match(/(?:^|\n)\d+\. /g) || []).length, 12, "exactly twelve numbered rules");
  assert.match(FLEET_METHOD_KERNEL, /# The Fleet Method \(always on\)/);
  assert.match(FLEET_METHOD_KERNEL, /^1\. Orient first\./m);
  assert.match(FLEET_METHOD_KERNEL, /^12\. Compound memory\./m);
  assert.match(FLEET_METHOD_KERNEL, /# Working conventions in this IDE/);
  assert.match(FLEET_METHOD_KERNEL, /permission cards/);
  assert.match(FLEET_METHOD_KERNEL, /Verify the exact artifact you ship/);
  assert.match(FLEET_METHOD_KERNEL, /Mark anything assumed or left unverified/);
});

test("readVaultMemory extracts the Now decisions and ranked lessons and counts their bytes", () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-method-"));
  const prev = process.env.FLEET_IDE_VAULT;
  try {
    fs.writeFileSync(
      path.join(vault, "decisions.md"),
      [
        "# Decisions",
        "## Old",
        "- D-0 old decision",
        "## Now",
        "- D-1 keep inputs small",
        "  continuation should not count",
        "- D-2 prove before claim",
        "- D-3 third",
        "- D-4 fourth",
        "- D-5 fifth",
        "- D-6 sixth over the cap",
        "## Later",
        "- D-9 not current",
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(vault, "lessons.md"),
      [
        "# Lessons",
        "- plain note ignored",
        "- [3x] lesson one",
        "- [1x] lesson two",
        ...Array.from({ length: 12 }, (_, i) => "- [2x] extra " + (i + 1)),
      ].join("\n"),
    );
    process.env.FLEET_IDE_VAULT = vault;
    const mem = readVaultMemory();
    assert.equal(
      mem.decisions,
      "- D-1 keep inputs small\n- D-2 prove before claim\n- D-3 third\n- D-4 fourth\n- D-5 fifth",
      "top five bullets from Now only",
    );
    assert.equal(mem.lessons.split("\n").length, 12, "at most twelve ranked lessons");
    assert.equal(mem.lessons.split("\n")[0], "- [3x] lesson one");
    assert.equal(mem.lessons.split("\n")[1], "- [1x] lesson two");
    assert.equal(mem.lessons.includes("plain note ignored"), false);
    assert.equal(mem.lessons.includes("extra 11"), false);
    assert.equal(mem.bytes, mem.decisions.length + mem.lessons.length);
  } finally {
    if (prev === undefined) delete process.env.FLEET_IDE_VAULT;
    else process.env.FLEET_IDE_VAULT = prev;
    fs.rmSync(vault, { recursive: true, force: true });
  }
});

test("readVaultMemory caps long lines, falls back without Now, and reports missing files", () => {
  const longDecision = "- " + "d".repeat(800);
  const longLesson = "- [9x] " + "l".repeat(500);
  withVault(
    (vault) => {
      fs.writeFileSync(path.join(vault, "decisions.md"), "# Decisions\n- D-a first\n" + longDecision + "\n- " + "x".repeat(5000) + "\n");
      fs.writeFileSync(path.join(vault, "lessons.md"), "- [9x] " + "l".repeat(500) + "\n");
    },
    () => {
      const mem = readVaultMemory();
      assert.equal(mem.decisions.split("\n").length, 3, "no Now section falls back to the head bullets");
      assert.ok(mem.decisions.split("\n").every((line) => line.length <= 700), "decision lines cap at 700");
      assert.equal(mem.lessons.length, 420, "lesson lines cap at 420");
      assert.equal(mem.lessons, longLesson.slice(0, 420));
      assert.equal(mem.bytes, mem.decisions.length + mem.lessons.length);
    },
  );
  withVault(
    () => {},
    () => {
      const mem = readVaultMemory();
      assert.equal(mem.decisions, "(decisions.md not available)");
      assert.equal(mem.lessons, "(lessons.md not available)");
      assert.equal(mem.bytes, mem.decisions.length + mem.lessons.length);
    },
  );
});

test("buildSystemPrompt includes the project and live vault memory", () => {
  withVault(
    (vault) => {
      fs.writeFileSync(path.join(vault, "decisions.md"), "## Now\n- D-1 settle on TS\n");
      fs.writeFileSync(path.join(vault, "lessons.md"), "- [4x] write the check first\n");
    },
    () => {
      const prompt = buildSystemPrompt("Stolos", "/home/cayleb/Desktop/Stolos");
      assert.ok(prompt.startsWith(FLEET_METHOD_KERNEL), "kernel comes first");
      assert.match(prompt, /# Session memory \(loaded at start from the Fleet vault\)/);
      assert.match(prompt, /Project: Stolos \(\/home\/cayleb\/Desktop\/Stolos\)/);
      assert.match(prompt, /## Standing decisions \(top\)\n- D-1 settle on TS/);
      assert.match(prompt, /## Ranked lessons \(top\)\n- \[4x\] write the check first/);
      assert.match(prompt, /Use this memory; it is settled\./);
    },
  );
  withVault(
    () => {},
    () => {
      const prompt = buildSystemPrompt("Empty", "/tmp/empty");
      assert.match(prompt, /## Standing decisions \(top\)\n\(decisions\.md not available\)/);
      assert.match(prompt, /## Ranked lessons \(top\)\n\(lessons\.md not available\)/);
    },
  );
});
