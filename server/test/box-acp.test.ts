// Tests for box-acp.ts: per-engine bwrap overlay mounts, symlink safety, and isolated gemini dir.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { acpMounts, resolveRealExecutable } from "../src/box-acp.ts";
import { boxCommand, prepareBox } from "../src/box.ts";
import { make, run, skip } from "./box-kit.ts";

function fakeHome(t: { after: (fn: () => void) => void }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-box-acp-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("opencode isolates config/state/uv-cache via tmpfs and binds share without tmp-overlay while masking subdirs & backups", (t) => {
  const home = fakeHome(t);
  for (const rel of [".local/share/rune-opencode", ".config/opencode/plugins", ".local/share/opencode/bin", ".local/share/opencode/blobs", ".local/share/opencode/tool-output", ".local/state/opencode"]) {
    fs.mkdirSync(path.join(home, rel), { recursive: true });
  }
  fs.writeFileSync(path.join(home, ".local/share/opencode/auth.json"), "{}\n");
  fs.writeFileSync(path.join(home, ".local/share/opencode/auth.json.bak"), "OLD\n");
  fs.writeFileSync(path.join(home, ".local/share/opencode/opencode.db"), "DB\n");

  const args = acpMounts({ engine: "opencode" }, { home, overlayCheck: () => true });
  const joined = args.join(" ");
  assert.match(joined, /--ro-bind-try .*rune-opencode .*rune-opencode/);
  assert.match(joined, /--tmpfs .*\.config\/opencode/, "must isolate host ~/.config/opencode plugins");
  assert.doesNotMatch(joined, /--tmp-overlay .*\.config\/opencode/);
  assert.match(joined, /--tmpfs .*\.local\/state\/opencode/);
  assert.match(joined, /--size \d+ --tmpfs .*\.cache\/uv/);
  assert.doesNotMatch(joined, /--tmp-overlay .*\.local\/share\/opencode/, "must NEVER --tmp-overlay ~/.local/share/opencode");
  assert.match(joined, /--bind .*\.local\/share\/opencode .*\.local\/share\/opencode/);
  assert.match(joined, /--ro-bind-try .*\.local\/share\/opencode\/bin .*\.local\/share\/opencode\/bin/);
  assert.match(joined, /--tmpfs .*\.local\/share\/opencode\/blobs/);
  assert.match(joined, /--tmpfs .*\.local\/share\/opencode\/tool-output/);
  assert.match(joined, /--ro-bind \/dev\/null .*\.local\/share\/opencode\/auth\.json\.bak/);

  const freshHome = fakeHome(t);
  const runDir = path.join(freshHome, "run-oc");
  const withRun = acpMounts({ engine: "opencode", runDir }, { home: freshHome, overlayCheck: () => true });
  assert.match(withRun.join(" "), /--bind .*run-oc\/opencode-share .*\.local\/share\/opencode/);
  assert.ok(fs.existsSync(path.join(runDir, "opencode-share")));
});

test("codex and pi fall back to tmpfs when overlayfs is unavailable or dir missing", (t) => {
  const home = fakeHome(t);
  fs.mkdirSync(path.join(home, ".codex"), { recursive: true });
  const codexOverlay = acpMounts({ engine: "codex" }, { home, overlayCheck: () => true });
  assert.deepEqual(codexOverlay, ["--overlay-src", path.join(home, ".codex"), "--tmp-overlay", path.join(home, ".codex")]);

  const codexNoOverlay = acpMounts({ engine: "codex" }, { home, overlayCheck: () => false });
  assert.deepEqual(codexNoOverlay, ["--tmpfs", path.join(home, ".codex")]);

  const piMissing = acpMounts({ engine: "pi" }, { home, overlayCheck: () => true });
  assert.deepEqual(piMissing, ["--tmpfs", path.join(home, ".pi")]);
});

test("gemini NEVER mounts host ~/.gemini; binds isolated per-run dir or tmpfs instead", (t) => {
  const home = fakeHome(t);
  fs.mkdirSync(path.join(home, ".gemini/antigravity"), { recursive: true });
  const runDir = path.join(home, "run-1");

  const withRun = acpMounts({ engine: "gemini", runDir }, { home, overlayCheck: () => true });
  assert.deepEqual(withRun, ["--bind", path.join(runDir, "gemini"), path.join(home, ".gemini")]);
  assert.ok(!withRun.includes("--overlay-src"), "must never overlay host ~/.gemini");
  assert.ok(fs.existsSync(path.join(runDir, "gemini")), "isolated gemini dir created");

  const withoutRun = acpMounts({ engine: "gemini" }, { home, overlayCheck: () => true });
  assert.deepEqual(withoutRun, ["--tmpfs", path.join(home, ".gemini")]);
});

test("resolveRealExecutable dereferences symlinks so bwrap never mounts onto a symlink destination", (t) => {
  const dir = fakeHome(t);
  const realFile = path.join(dir, "real-claude");
  const linkFile = path.join(dir, "latest-claude");
  fs.writeFileSync(realFile, "#!/bin/sh\n", { mode: 0o755 });
  fs.symlinkSync(realFile, linkFile);

  assert.equal(resolveRealExecutable(linkFile), fs.realpathSync(realFile));
  const args = acpMounts({ engine: "claude", extraReadOnly: [{ from: linkFile, to: linkFile }] }, { home: dir });
  assert.deepEqual(args, ["--ro-bind-try", fs.realpathSync(realFile), fs.realpathSync(realFile)]);
});

test("real bwrap box with codex tmp-overlay keeps host ~/.codex untouched while allowing writes inside", { skip }, async () => {
  const spec = await make("acp-overlay");
  const codexDir = path.join(os.homedir(), ".codex");
  const sentinel = path.join(codexDir, "stolos-acp-overlay-test-sentinel");
  await prepareBox(spec.project, spec.reads);
  const fullSpec = { ...spec, acp: { engine: "codex" as const } };
  const cmd = boxCommand(fullSpec, ["/bin/sh", "-c", `echo inside > "${sentinel}" && cat "${sentinel}"`]);
  assert.ok(cmd.args.some((a) => a === "--tmp-overlay" || a === "--tmpfs"));
  const ran = await run(fullSpec, `echo inside > "${sentinel}" && cat "${sentinel}"`);
  assert.equal(ran.code, 0, ran.out);
  assert.equal(ran.out.trim(), "inside");
  assert.equal(fs.existsSync(sentinel), false, "overlay write must never reach host ~/.codex");
});
