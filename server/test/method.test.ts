import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  FLEET_METHOD_KERNEL,
  METHOD_STEPS,
  buildSystemPrompt,
  defaultVaultPath,
  readVaultMemory,
  resolveVaultPath,
  validateConfiguredVaultPath,
  vaultSettings,
} from "../src/method.ts";

const PLACEHOLDER = /\((?:decisions|lessons)\.md not available\)/;

function assertNoPlaceholders(prompt: string): void {
  assert.doesNotMatch(prompt, PLACEHOLDER, "no unavailable-file placeholder leaks into the prompt");
  assert.doesNotMatch(prompt, /\([^)\n]*not available[^)\n]*\)/, "no parenthetical unavailable text leaks into the prompt");
}

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function withVault<T>(setup: (vault: string) => void, run: (vault: string) => T): T {
  const dir = tempDir("fleet-method-");
  try {
    setup(dir);
    return run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function withVaultEnv<T>(value: string | undefined, run: () => T): T {
  const prev = process.env.FLEET_IDE_VAULT;
  if (value === undefined) delete process.env.FLEET_IDE_VAULT;
  else process.env.FLEET_IDE_VAULT = value;
  try {
    return run();
  } finally {
    if (prev === undefined) delete process.env.FLEET_IDE_VAULT;
    else process.env.FLEET_IDE_VAULT = prev;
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
  assert.match(METHOD_STEPS[0].hint, /README, glossary, ADRs, code/);
  assert.doesNotMatch(METHOD_STEPS[0].hint, /project note/i);
  assert.match(METHOD_STEPS[4].hint, /Receipt: check after the last edit/);
});

test("FLEET_METHOD_KERNEL names all twelve rules and the working conventions without a project note", () => {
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
  assert.match(FLEET_METHOD_KERNEL, /"criterion":"<observable result>","check":"<exact shell command>"/);
  assert.match(FLEET_METHOD_KERNEL, /run a check after every command that could change files or state/);
  assert.match(FLEET_METHOD_KERNEL, /Tiny explicit edits .*skip orientation reads and extra confirmation steps/);
  assert.match(FLEET_METHOD_KERNEL, /not to run commands, do not read AGENTS\.md, README or config just to confirm/);
  assert.match(FLEET_METHOD_KERNEL, /Mark anything assumed or left unverified/);
  assert.doesNotMatch(FLEET_METHOD_KERNEL, /project note/i, "the kernel does not tell the agent to read a project note");
  assert.match(FLEET_METHOD_KERNEL, /Read the README, GLOSSARY\.md, docs\/adr, SCOPE\.md/);
  assert.match(FLEET_METHOD_KERNEL, /Read the vault's decisions and lessons/);
  assert.match(FLEET_METHOD_KERNEL, /# Task-fit first/);
  assert.match(FLEET_METHOD_KERNEL, /do not load skills, do not read README, AGENTS\.md, GLOSSARY\.md, SCOPE\.md or docs\/adr, do not list the workspace, and do not run a baseline check before editing/);
  assert.match(FLEET_METHOD_KERNEL, /Do not load a skill for a clear small task that already names the files, change and check/);
  assert.match(FLEET_METHOD_KERNEL, /Never probe, read, try to run, or inspect a file only to delete it/);
  assert.match(FLEET_METHOD_KERNEL, /batch independent reads into one message/);
  assert.match(FLEET_METHOD_KERNEL, /batch independent edits into one message/);
  assert.match(FLEET_METHOD_KERNEL, /only run a baseline check before editing when the task explicitly asks for one before the edit/);
});

test("readVaultMemory extracts the Now decisions and ranked lessons and counts their bytes", () => {
  const vault = tempDir("fleet-method-");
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
    const mem = readVaultMemory({ env: { FLEET_IDE_VAULT: vault } });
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
    assert.equal(mem.lessonsIndex, "");
    assert.equal(mem.bytes, mem.decisions.length + mem.lessons.length + mem.lessonsIndex.length);
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
});

test("readVaultMemory caps long lines, falls back without Now, and omits missing files", () => {
  const longDecision = "- " + "d".repeat(800);
  const longLesson = "- [9x] " + "l".repeat(500);
  withVault(
    (vault) => {
      fs.writeFileSync(path.join(vault, "decisions.md"), "# Decisions\n- D-a first\n" + longDecision + "\n- " + "x".repeat(5000) + "\n");
      fs.writeFileSync(path.join(vault, "lessons.md"), "- [9x] " + "l".repeat(500) + "\n");
    },
    (vault) => {
      const mem = readVaultMemory({ env: { FLEET_IDE_VAULT: vault } });
      assert.equal(mem.decisions.split("\n").length, 3, "no Now section falls back to the head bullets");
      assert.ok(mem.decisions.split("\n").every((line) => line.length <= 700), "decision lines cap at 700");
      assert.equal(mem.lessons.length, 420, "lesson lines cap at 420");
      assert.equal(mem.lessons, longLesson.slice(0, 420));
      assert.equal(mem.bytes, mem.decisions.length + mem.lessons.length + mem.lessonsIndex.length);
    },
  );
  withVault(
    () => {},
    (vault) => {
      const mem = readVaultMemory({ env: { FLEET_IDE_VAULT: vault } });
      assert.equal(mem.decisions, "");
      assert.equal(mem.lessons, "");
      assert.equal(mem.lessonsIndex, "");
      assert.equal(mem.bytes, 0);
    },
  );
});

test("buildSystemPrompt includes present files, a custom configured path, and omits absent sections", () => {
  withVault(
    (vault) => {
      fs.writeFileSync(path.join(vault, "decisions.md"), "## Now\n- D-1 settle on TS\n");
      fs.writeFileSync(path.join(vault, "lessons.md"), "- [4x] write the check first\n");
    },
    (vault) => {
      const prompt = buildSystemPrompt("Stolos", "/home/cayleb/Desktop/Stolos", { vaultPath: vault, env: {} });
      assert.ok(prompt.startsWith(FLEET_METHOD_KERNEL), "kernel comes first");
      assert.match(prompt, /# Session memory \(loaded at start from the Fleet vault\)/);
      assert.match(prompt, /Project: Stolos \(\/home\/cayleb\/Desktop\/Stolos\)/);
      assert.match(prompt, /## Standing decisions \(top\)\n- D-1 settle on TS/);
      assert.match(prompt, /## Ranked lessons \(top\)\n- \[4x\] write the check first/);
      assert.match(prompt, /Use this memory; it is settled\./);
      assertNoPlaceholders(prompt);
    },
  );

  withVault(
    (vault) => {
      fs.writeFileSync(path.join(vault, "lessons.md"), "- [2x] only lessons here\n");
    },
    (vault) => {
      const prompt = buildSystemPrompt("OnlyLessons", "/tmp/only-lessons", { vaultPath: vault, env: {} });
      assert.doesNotMatch(prompt, /## Standing decisions/);
      assert.doesNotMatch(prompt, /decisions\.md/);
      assert.match(prompt, /## Ranked lessons \(top\)\n- \[2x\] only lessons here/);
      assertNoPlaceholders(prompt);
    },
  );

  withVault(
    (vault) => {
      fs.writeFileSync(path.join(vault, "decisions.md"), "## Now\n- D-2 only decisions here\n");
    },
    (vault) => {
      const prompt = buildSystemPrompt("OnlyDecisions", "/tmp/only-decisions", { vaultPath: vault, env: {} });
      assert.doesNotMatch(prompt, /## Ranked lessons/);
      assert.doesNotMatch(prompt, /lessons\.md/);
      assert.match(prompt, /## Standing decisions \(top\)\n- D-2 only decisions here/);
      assertNoPlaceholders(prompt);
    },
  );
});

test("readVaultMemory loads the accepted lessons index capped at 50 lines and 160 characters per line", () => {
  withVault(
    (vault) => {
      const lines = Array.from({ length: 55 }, (_, i) => "- [mechanical] lsn_" + i + ": " + "x".repeat(200));
      fs.writeFileSync(path.join(vault, "lessons.index.md"), lines.join("\n") + "\n");
    },
    (vault) => {
      const mem = readVaultMemory({ vaultPath: vault, env: {} });
      const lines = mem.lessonsIndex.split("\n");
      assert.equal(lines.length, 50, "index loads at most 50 lines");
      assert.ok(lines.every((l) => l.length <= 160), "each loaded index line caps at 160 characters");
      assert.ok(mem.lessonsIndex.replace(/\n/g, "").length <= 8000, "loaded index stays within the stated 2,000-token budget");
      const prompt = buildSystemPrompt("Index", "/tmp/index", { vaultPath: vault, env: {} });
      assert.match(prompt, /## Accepted lessons index \(max 50 lines, about 2000 tokens\)/);
      assert.match(prompt, /Full lesson bodies load on demand/);
    },
  );
});

test("buildSystemPrompt omits memory when the default vault folder is absent", () => {
  const home = tempDir("fleet-method-home-");
  try {
    const prompt = buildSystemPrompt("Empty", "/tmp/empty", { env: {}, home });
    assert.ok(prompt.startsWith(FLEET_METHOD_KERNEL));
    assert.match(prompt, /Project: Empty \(\/tmp\/empty\)/);
    assert.doesNotMatch(prompt, /## Standing decisions/);
    assert.doesNotMatch(prompt, /## Ranked lessons/);
    assert.doesNotMatch(prompt, /Use this memory; it is settled\./);
    assertNoPlaceholders(prompt);
    assert.equal(fs.existsSync(path.join(home, "Work", "vault")), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("vault path precedence is saved setting over env over the default", () => {
  withVault(
    (settingVault) => {
      fs.writeFileSync(path.join(settingVault, "decisions.md"), "## Now\n- D-setting wins\n");
    },
    (settingVault) => {
      withVault(
        (envVault) => {
          fs.writeFileSync(path.join(envVault, "decisions.md"), "## Now\n- D-env used when no setting\n");
        },
        (envVault) => {
          const selected = resolveVaultPath(settingVault, { FLEET_IDE_VAULT: envVault }, "/nonexistent-home");
          assert.deepEqual(selected, { path: settingVault, source: "setting" });
          const fromEnv = resolveVaultPath("   ", { FLEET_IDE_VAULT: envVault }, "/nonexistent-home");
          assert.deepEqual(fromEnv, { path: envVault, source: "env" });
          const fallback = resolveVaultPath(undefined, {}, "/tmp/home-for-default");
          assert.deepEqual(fallback, { path: path.join("/tmp/home-for-default", "Work", "vault"), source: "default" });

          const settingPrompt = buildSystemPrompt("Precedence", "/tmp/proj", { vaultPath: settingVault, env: { FLEET_IDE_VAULT: envVault } });
          assert.match(settingPrompt, /D-setting wins/);
          assert.doesNotMatch(settingPrompt, /D-env used when no setting/);
          assertNoPlaceholders(settingPrompt);

          const envPrompt = buildSystemPrompt("Precedence", "/tmp/proj", { vaultPath: "  ", env: { FLEET_IDE_VAULT: envVault } });
          assert.match(envPrompt, /D-env used when no setting/);
          assert.doesNotMatch(envPrompt, /D-setting wins/);
          assertNoPlaceholders(envPrompt);
        },
      );
    },
  );
});

test("vaultSettings reports the effective path, real default and source", () => {
  const expectedHome = os.homedir();
  withVaultEnv(undefined, () => {
    const def = vaultSettings(undefined);
    assert.equal(def.vaultPath, defaultVaultPath(expectedHome));
    assert.equal(def.defaultVaultPath, path.join(expectedHome, "Work", "vault"));
    assert.equal(def.source, "default");
  });
  withVaultEnv("/tmp/env-vault", () => {
    const env = vaultSettings(" ");
    assert.equal(env.vaultPath, "/tmp/env-vault");
    assert.equal(env.source, "env");
  });
  withVaultEnv("/tmp/env-vault", () => {
    const saved = vaultSettings("/tmp/saved-vault");
    assert.equal(saved.vaultPath, "/tmp/saved-vault");
    assert.equal(saved.source, "setting");
  });
});

test("configured vault paths are refused when relative, missing, secret or unreadable", () => {
  withVault(
    () => {},
    (base) => {
      assert.throws(
        () => readVaultMemory({ vaultPath: "relative/vault", env: {} }),
        (err: Error & { status?: number }) => err.status === 400 && /absolute path or start with ~\//.test(err.message),
      );
      const missing = path.join(base, "missing-vault");
      assert.throws(
        () => readVaultMemory({ vaultPath: missing, env: {} }),
        (err: Error & { status?: number }) => err.status === 400 && /Vault setting does not exist/.test(err.message),
      );
      assert.throws(
        () => readVaultMemory({ env: { FLEET_IDE_VAULT: missing } }),
        (err: Error & { status?: number }) => err.status === 400 && /FLEET_IDE_VAULT does not exist/.test(err.message),
      );

      const ssh = path.join(base, ".ssh");
      fs.mkdirSync(ssh);
      const linked = path.join(base, "linked-vault");
      fs.symlinkSync(ssh, linked);
      for (const secret of [ssh, linked]) {
        assert.throws(
          () => readVaultMemory({ vaultPath: secret, env: {} }),
          (err: Error & { status?: number }) => err.status === 400 && /Secret folders cannot be used as the vault path/.test(err.message),
        );
      }

      const unreadable = path.join(base, "unreadable-vault");
      fs.mkdirSync(unreadable);
      fs.chmodSync(unreadable, 0o000);
      try {
        assert.throws(
          () => validateConfiguredVaultPath(unreadable, "Vault setting"),
          (err: Error & { status?: number }) => err.status === 400 && /not readable/.test(err.message),
        );
      } finally {
        fs.chmodSync(unreadable, 0o755);
      }

      const notFolder = path.join(base, "vault-file");
      fs.writeFileSync(notFolder, "not a folder\n");
      assert.throws(
        () => readVaultMemory({ vaultPath: notFolder, env: {} }),
        (err: Error & { status?: number }) => err.status === 400 && /is not a folder/.test(err.message),
      );
    },
  );
});

test("missing default vault is allowed, but unsafe or unreadable files fail visibly", () => {
  const home = tempDir("fleet-method-home-");
  try {
    const missingDefault = defaultVaultPath(home);
    assert.equal(validateConfiguredVaultPath(missingDefault, "Vault path", home), path.resolve(missingDefault));
    assert.deepEqual(readVaultMemory({ env: {}, home }), { decisions: "", lessons: "", lessonsIndex: "", bytes: 0 });

    const vault = path.join(home, "Work", "vault");
    fs.mkdirSync(vault, { recursive: true });
    const outside = path.join(home, "outside-decisions.md");
    fs.writeFileSync(outside, "## Now\n- D-secret-outside\n");
    fs.symlinkSync(outside, path.join(vault, "decisions.md"));
    assert.throws(
      () => readVaultMemory({ env: {}, home }),
      (err: Error & { status?: number }) => err.status === 400 && /Cannot read vault file decisions\.md:.*Symbolic link refused/.test(err.message),
    );
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
