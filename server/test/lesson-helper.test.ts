import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  addLesson,
  LESSON_KILL_GRACE_MS,
  LESSON_MAX_OUTPUT_BYTES,
  LESSON_TIMEOUT_MS,
} from "../src/fleet.ts";

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readPid(file: string): number {
  const pid = Number(fs.readFileSync(file, "utf8").trim());
  assert.ok(Number.isInteger(pid) && pid > 0, "helper wrote its pid");
  return pid;
}

async function withHelperRepo(script: string, run: (repo: string, pidFile: string) => Promise<void>): Promise<void> {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-lesson-repo-"));
  const pidFile = path.join(repo, "helper.pid");
  fs.mkdirSync(path.join(repo, "scripts"));
  fs.writeFileSync(path.join(repo, "scripts", "lessons.py"), script.replaceAll("__PID_FILE__", JSON.stringify(pidFile)));
  const prev = process.env.FLEET_IDE_FLEET_REPO;
  process.env.FLEET_IDE_FLEET_REPO = repo;
  try {
    await run(repo, pidFile);
  } finally {
    if (prev === undefined) delete process.env.FLEET_IDE_FLEET_REPO;
    else process.env.FLEET_IDE_FLEET_REPO = prev;
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

test("lesson helper defaults stay bounded", () => {
  assert.equal(LESSON_TIMEOUT_MS, 15000);
  assert.equal(LESSON_KILL_GRACE_MS, 100);
  assert.equal(LESSON_MAX_OUTPUT_BYTES, 1024 * 1024);
});

test("stubborn lesson helper times out, escalates to SIGKILL and leaves no child", { timeout: 5000 }, async () => {
  const script = [
    "import os, signal, time",
    "signal.signal(signal.SIGTERM, signal.SIG_IGN)",
    "with open(__PID_FILE__, 'w') as f:",
    "    f.write(str(os.getpid()))",
    "    f.flush()",
    "time.sleep(2)",
    "",
  ].join("\n");
  await withHelperRepo(script, async (_repo, pidFile) => {
    const started = Date.now();
    const result = await addLesson("stubborn lesson", { timeoutMs: 500, killGraceMs: 80 });
    const elapsed = Date.now() - started;
    assert.equal(result.ok, false);
    assert.match(result.output, /timed out after 500ms/i);
    assert.ok(result.output.length <= 500, "failure output is bounded");
    assert.ok(elapsed >= 450, "waited for the timeout; elapsed " + elapsed);
    assert.ok(elapsed < 2000, "resolved near the bound; elapsed " + elapsed);
    const pid = readPid(pidFile);
    assert.equal(processAlive(pid), false, "SIGTERM-ignoring helper was killed");
  });
});

test("noisy stubborn lesson helper over the cap resolves and leaves no child", { timeout: 5000 }, async () => {
  const script = [
    "import os, signal, sys, time",
    "signal.signal(signal.SIGTERM, signal.SIG_IGN)",
    "with open(__PID_FILE__, 'w') as f:",
    "    f.write(str(os.getpid()))",
    "    f.flush()",
    "sys.stdout.write('A' * 700)",
    "sys.stdout.flush()",
    "sys.stderr.write('B' * 700)",
    "sys.stderr.flush()",
    "time.sleep(2)",
    "",
  ].join("\n");
  await withHelperRepo(script, async (_repo, pidFile) => {
    const started = Date.now();
    const result = await addLesson("noisy lesson", { timeoutMs: 4000, killGraceMs: 80, maxOutputBytes: 1024 });
    const elapsed = Date.now() - started;
    assert.equal(result.ok, false);
    assert.match(result.output, /output exceeded 1024 bytes/i);
    assert.ok(result.output.length <= 500, "overflow output is bounded");
    assert.ok(elapsed < 1500, "overflow kills promptly; elapsed " + elapsed);
    const pid = readPid(pidFile);
    assert.equal(processAlive(pid), false, "noisy SIGTERM-ignoring helper was killed");
  });
});
