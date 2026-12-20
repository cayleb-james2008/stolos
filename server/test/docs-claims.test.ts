import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repo = path.resolve(import.meta.dirname, "../..");

function readDoc(name: string): string {
  return fs.readFileSync(path.join(repo, name), "utf8");
}

function flat(text: string): string {
  return text.replace(/\s+/g, " ");
}

test("user docs match the setup page, shell edit limits, curl, CI triggers and Origin guard", () => {
  const readme = flat(readDoc("README.md"));
  const install = flat(readDoc("INSTALL.md"));
  const contributing = flat(readDoc("CONTRIBUTING.md"));
  const coding = flat(readDoc("CODING_STANDARDS.md"));

  // Install and launcher requirements include curl.
  assert.match(readme, /Linux, Node 26, `curl` \(for `install-local\.sh` and the launcher\)/);
  assert.match(install, /\*\*`curl`\*\* on `PATH`\. `install-local\.sh` and the launcher's health checks use it\./);
  assert.match(install, /command -v curl/);
  assert.match(contributing, /`curl` \(for `install-local\.sh` and the launcher\)/);

  // Shell writes have no diff and cannot be restored; file edits can be.
  assert.match(readme, /You can undo file edits\./);
  assert.match(readme, /Shell commands that write files are recorded as `shell` edits with no diff and cannot be restored\./);
  assert.match(readme, /Shell commands that write files appear as `shell` changes with no diff preview and cannot be restored from here\./);
  assert.doesNotMatch(readme, /You can undo edits\./);
  assert.doesNotMatch(readme, /The \*\*Changes\*\* sheet lists every changed file with the approved diff\./);

  // CI triggers are pushes to main and pull requests.
  assert.match(readme, /on pushes to `main` and on pull requests/);
  assert.doesNotMatch(readme, /on every push and pull request/);

  // Host is always required; a present non-loopback Origin is rejected and a missing Origin is accepted.
  assert.match(readme, /always requires a loopback `Host`, rejects an `Origin` header when present if it is not loopback/);
  assert.doesNotMatch(readme, /requires a loopback `Host`\/`Origin`/);
  assert.match(coding, /An `Origin` header is allowed only when it matches loopback; a missing `Origin` is accepted\./);
  assert.match(coding, /reject an `Origin` header when present if it is not loopback\/allowed/);
  assert.doesNotMatch(coding, /non-loopback origins/);
  assert.match(contributing, /present non-loopback Origin is rejected/);

  // Without a built screen the daemon serves the setup page, not a 404.
  assert.match(contributing, /serves a setup page at `\/` that says the web screen is not built yet/);
  assert.match(contributing, /serves a setup page without it/);
  assert.doesNotMatch(contributing, /daemon 404s without it/);

  // Settings and README agree on the canonical theme names and permission-mode wording.
  const settings = flat(readDoc("web/src/ide/dialogs/SettingsDialog.tsx"));
  const themeCopy = "System is the default and follows your desktop scheme. Day Press is the light theme; Night Press is the dark one.";
  const permissionCopy =
    "Ask asks before file edits made through Stolos. Auto and Full access skip those file edit approvals. Shell command approval follows the `fx` permission requests and Stolos policy.";
  assert.match(settings, /label: "Day Press"/);
  assert.match(settings, /label: "Night Press"/);
  assert.ok(settings.includes(themeCopy), "Settings uses the canonical Day Press / Night Press theme copy");
  assert.ok(readme.includes(themeCopy), "README uses the canonical Day Press / Night Press theme copy");
  assert.ok(settings.includes(permissionCopy), "Settings uses the agreed permission-mode copy");
  assert.ok(readme.includes(permissionCopy), "README uses the agreed permission-mode copy");
  assert.doesNotMatch(settings, /Paper is the light theme|Night is the dark one|Full access never asks|Auto only asks when the engine flags risk/);
  assert.doesNotMatch(settings, /label: "Paper"|label: "Night"/);
  assert.doesNotMatch(readme, /Full access never asks|Auto only asks when the engine flags risk|only after they approve each change|You see and approve each action/);

  // The visual-system ADR names the same Settings theme choices.
  const adr2 = flat(readDoc("docs/adr/0002-flat-night-press-visual-system.md"));
  assert.match(adr2, /Settings dialog switches System \/ Day Press \/ Night Press\./);
  assert.doesNotMatch(adr2, /System \/ Paper \/ Night/);
});
