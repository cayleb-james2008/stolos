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

  // Turn undo restores all workspace files including approved shell writes, and names partial results.
  assert.match(readme, /You can undo a whole turn\./);
  assert.match(readme, /Each turn that changed workspace files shows \*\*Undo this turn\*\*/);
  assert.match(readme, /Shell commands that write files appear as `shell` changes with no diff preview\./);
  assert.match(readme, /Files the app cannot restore, such as a file deleted outside the workspace, a file changed outside the app, or a file too large to snapshot, are named as not restored/);
  assert.doesNotMatch(readme, /cannot be restored from here|cannot be restored\./);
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
    "Ask asks before edits and one-way steps. Auto runs edits, checks and snapshot-backed shell writes on its own, and asks only before one-way steps. Full access never stops to ask; it records each step's tier in the receipt and keeps undo where it can snapshot.";
  assert.match(settings, /label: "Day Press"/);
  assert.match(settings, /label: "Night Press"/);
  assert.ok(settings.includes(themeCopy), "Settings uses the canonical Day Press / Night Press theme copy");
  assert.ok(readme.includes(themeCopy), "README uses the canonical Day Press / Night Press theme copy");
  assert.ok(settings.includes(permissionCopy), "Settings uses the agreed permission-mode copy");
  assert.ok(readme.includes(permissionCopy), "README uses the agreed permission-mode copy");
  assert.doesNotMatch(settings, /Paper is the light theme|Night is the dark one|Full access never asks|Auto only asks when the engine flags risk/);
  assert.doesNotMatch(settings, /label: "Paper"|label: "Night"/);
  assert.doesNotMatch(readme, /Full access never asks$|Auto only asks when the engine flags risk|only after they approve each change|You see and approve each action/);
  assert.match(readme, /New runs start in Auto/);

  // The visual-system ADR names the same Settings theme choices.
  const adr2 = flat(readDoc("docs/adr/0002-flat-night-press-visual-system.md"));
  assert.match(adr2, /Settings dialog switches System \/ Day Press \/ Night Press\./);
  assert.doesNotMatch(adr2, /System \/ Paper \/ Night/);

  // Vault memory path requirement, setting/env names and default are documented.
  const vaultRequirement =
    "Fleet Method memory reads `decisions.md`, hand-editable prose `lessons.md` and the accepted lessons index `lessons.index.md` from the vault folder. The default is `~/Work/vault`. Set it in Settings → Method → Vault path (saved as the `vaultPath` setting) or with the `FLEET_IDE_VAULT` environment variable; the saved setting overrides the env var, which overrides the default. The vault folder is optional at the default path: missing files are omitted. A configured path that is missing, unreadable or unsafe fails the run with a visible error.";
  assert.ok(readme.includes(vaultRequirement), "README states the vault requirement, both ways to set it and the default");
  assert.match(readme, /`vaultPath` setting/);
  assert.match(readme, /`FLEET_IDE_VAULT` environment variable/);
  assert.match(readme, /`~\/Work\/vault`/);
  assert.match(readme, /Vault memory is optional\./);
  assert.doesNotMatch(readme, /Vault memory path is fixed\./);
  assert.match(install, /Vault memory \(optional\)\./);
  assert.match(install, /`vaultPath` setting/);
  assert.match(install, /`FLEET_IDE_VAULT` environment variable/);
  assert.match(install, /`~\/Work\/vault`/);
  assert.match(settings, />Vault memory path</);
  assert.match(settings, /aria-label="Vault path"/);
  assert.ok(
    settings.includes('const defaultVaultPath = maskHome(state.settings.defaultVaultPath, home) || "~/Work/vault";'),
    "Settings derives the displayed default from the server's real default",
  );
  assert.ok(
    settings.includes('const effectiveVaultPath = maskHome(state.settings.vaultPath, home) || state.settings.vaultPath;'),
    "Settings initializes the control from the server's effective vault path",
  );
  assert.ok(
    settings.includes("Default: {defaultVaultPath}. The saved vaultPath setting overrides FLEET_IDE_VAULT, which overrides the default."),
    "Settings helper copy shows the real default and names the setting/env precedence",
  );

  // README, INSTALL and the start page agree on what Stolos checks for fx and who owns login.
  const fxResponsibility =
    "Stolos checks that the `fx` binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run fails with the `fx` login error.";
  assert.ok(readme.includes(fxResponsibility), "README states the fx binary check and fx login responsibility");
  assert.equal(
    readme.split(fxResponsibility).length - 1,
    2,
    "README states the fx responsibility in both Requirements and Limits",
  );
  assert.ok(install.includes(fxResponsibility), "INSTALL states the fx binary check and fx login responsibility");
  assert.doesNotMatch(readme, /Stolos (?:verifies|checks|probes) (?:your )?fx login/i);
  assert.doesNotMatch(install, /fx login codex/);
  const startPlate = flat(readDoc("web/src/ide/StartPlate.tsx").replace(/<[^>]+>/g, ""));
  assert.ok(
    startPlate.replace(/`/g, "").includes(fxResponsibility.replace(/`/g, "")),
    "StartPlate states the same fx binary check and login responsibility",
  );
  assert.ok(
    readme.includes("`npm run smoke:fx` is optional and local.") && readme.includes("It is never run in CI"),
    "README documents the optional local real fx smoke",
  );
  assert.match(install, /`npm run smoke:fx` starts an isolated daemon/);
  assert.doesNotMatch(flat(readDoc(".github/workflows/ci.yml")), /smoke:fx|smoke-real-fx/);

  // README and GLOSSARY state solo runs and the three inbound ACP methods, with no coordinator claim.
  const glossary = flat(readDoc("GLOSSARY.md"));
  const soloRun = "Stolos runs one agent per run and does not create subagents.";
  const acpSupport =
    "Stolos implements three inbound ACP methods: `session/request_permission`, `fs/read_text_file` and `fs/write_text_file`. Other inbound requests get a method-not-implemented error. Unknown `session/update` variants show one visible notice per variant in a run episode, naming the variant, instead of being dropped silently.";
  assert.ok(readme.includes(soloRun), "README states solo runs");
  assert.ok(glossary.includes(soloRun), "GLOSSARY states solo runs");
  assert.ok(readme.includes(acpSupport), "README states the three supported inbound ACP methods and unknown-update notice");
  assert.ok(glossary.includes(acpSupport), "GLOSSARY states the three supported inbound ACP methods and unknown-update notice");
  assert.doesNotMatch(readme, /\bcoordinator\b/i, "README has no coordinator claim");
  assert.doesNotMatch(glossary, /\bcoordinator\b/i, "GLOSSARY has no coordinator claim");
  assert.doesNotMatch(glossary, /Fleet coordinator|Delegate —/);
  const rightRail = flat(readDoc("web/src/ide/RightRail.tsx"));
  assert.ok(rightRail.includes("Solo run. Stolos runs one agent per run and does not create subagents."));
  assert.doesNotMatch(rightRail, /Delegates:|Skills and delegates|\bdelegates\b/);
});
