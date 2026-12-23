// What an agent starts with, and what it may leave behind. Never his own notes: home and vault are made up here.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addStatus, keepLesson, saveNote, startingMemory } from "../src/memory.ts";
import { fleetRepo } from "../src/fleet.ts";

const REAL_FLEET = path.join(fleetRepo(), "scripts", "decisions_hook.py");
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-memory-")));
const home = path.join(root, "home");
const vault = path.join(home, "notes");
const project = { name: "Shop", path: path.join(home, "shop") };
const fleet = path.join(root, "fleet");
const before = { HOME: process.env.HOME, FLEET_IDE_FLEET_REPO: process.env.FLEET_IDE_FLEET_REPO };
const NOTE = "---\ntype: project\nname: shop\npaths:\n  - " + project.path + "\nupdated: 2026-01-02\n---\n# Shop\n\n## Now\n- Sells hats.\n\n## Status\n- 1 Jan: opened.\n\n## Next\n- Coats.\n";

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const script = (name: string, body: string) => write(path.join(fleet, "scripts", name), body);
const start = (over: Partial<Parameters<typeof startingMemory>[0]> = {}) => startingMemory({ project, vault, recentRuns: "", given: true, ...over });

beforeEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(fleet, { recursive: true, force: true });
  process.env.HOME = home;
  process.env.FLEET_IDE_FLEET_REPO = fleet;
  write(path.join(vault, "Home.md"), "# Home\n");
  write(path.join(vault, "projects", "shop.md"), NOTE);
  fs.mkdirSync(project.path, { recursive: true });
});
after(() => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

const HOOK = `import json, os, sys
cwd = json.load(sys.stdin)["cwd"]
vault = os.environ["FLEET_VAULT"]
text = "VAULT: " + vault + "\\n\\nGLOBAL DECISIONS (settled):\\n- one\\n- two\\n[more in decisions.md]\\n\\nPROJECT NOTE shop (~/notes/projects/shop.md):\\n# Shop\\n- a line of the note for " + cwd + "\\n\\nLESSONS (ranked):\\n- [2x] first\\n- [1x] second\\n- [1x] third"
print(json.dumps({"hookSpecificOutput": {"additionalContext": text}}))
`;

test("an agent starts with what Fleet says about this folder, and the screen lists only what was in it", async () => {
  script("decisions_hook.py", HOOK);
  write(path.join(home, ".agents", "AGENTS.md"), "# Rules\nBe kind.\n");
  write(path.join(project.path, "AGENTS.md"), "x\n");
  const memory = await start({ recentRuns: "Record of recent runs.\n- 2026-01-01 | Hats" });
  assert.match(memory.text, new RegExp("^Your one rule file is ~/\\.agents/AGENTS\\.md"));
  assert.doesNotMatch(memory.text, /Be kind/, "in the box fx reads the file itself");
  assert.ok(memory.text.includes("VAULT: " + vault) && memory.text.includes("a line of the note for " + project.path));
  assert.match(memory.text, /EARLIER RUNS IN THIS PROJECT[^]*\| Hats/);
  assert.deepEqual(memory.loaded, {
    project: "Shop",
    lessons: 3,
    notes: ["Your rules, ~/.agents/AGENTS.md", "Project note, ~/notes/projects/shop.md", "2 standing decisions", "1 earlier run in this project", "This project's AGENTS.md"],
  });
  assert.equal(memory.note, path.join(vault, "projects", "shop.md"));
});

test("outside the box the rules are quoted, and a rule file of fx's own is left to fx", async () => {
  write(path.join(home, ".agents", "AGENTS.md"), "# Rules\nBe kind.\n");
  assert.match((await start({ given: false })).text, /Be kind/);
  write(path.join(home, ".fx", "AGENTS.md"), "Other rules.\n");
  const own = await start({ given: false });
  assert.doesNotMatch(own.text, /Be kind/);
  assert.match(own.text, /~\/\.fx\/AGENTS\.md/);
});

test("without Fleet the agent is only told where the notes are; without a vault nothing is said", async () => {
  const pointer = await start();
  assert.equal(pointer.text, "The user keeps notes for every agent in " + vault + ". Read what fits this job before you start.");
  assert.deepEqual({ ...pointer, text: "" }, { text: "", loaded: { lessons: 0, notes: [] }, note: null, canNote: true, rules: false });
  assert.deepEqual(await start({ vault: null }), { text: "", loaded: { lessons: 0, notes: [] }, note: null, canNote: false, rules: false });
});

test("a Fleet script that fails is said and stops nothing", async () => {
  script("decisions_hook.py", "import sys\nsys.exit('the vault is locked')\n");
  assert.match((await start()).text, /Fleet could not sum them up: the vault is locked/);
  script("decisions_hook.py", "print('not json')\n");
  assert.match((await start()).text, /could not sum them up/);
});

test("a note named outside the vault is never written to", async () => {
  write(path.join(home, "elsewhere.md"), "mine\n");
  script("decisions_hook.py", HOOK.replace("~/notes/projects/shop.md", "~/elsewhere.md"));
  assert.equal((await start()).note, null);
  fs.rmSync(path.join(vault, "projects", "shop.md"));
  fs.symlinkSync(path.join(home, "elsewhere.md"), path.join(vault, "projects", "shop.md"));
  script("decisions_hook.py", HOOK);
  assert.equal((await start()).note, null);
});

test("Fleet's own script still gives what this reads out of it", { skip: fs.existsSync(REAL_FLEET) ? false : "Fleet is not on this computer" }, async () => {
  process.env.FLEET_IDE_FLEET_REPO = path.dirname(path.dirname(REAL_FLEET));
  write(path.join(vault, "decisions.md"), "# Decisions\n\n## Now\n- Hats are blue.\n");
  write(path.join(vault, "lessons.md"), "# Lessons\n- [2x, 2026-01-01] measure twice\n");
  const memory = await start();
  assert.match(memory.text, /Sells hats/);
  assert.match(memory.text, /measure twice/);
  assert.equal(memory.note, path.join(vault, "projects", "shop.md"));
  assert.equal(memory.loaded.lessons, 1);
  assert.ok(memory.loaded.notes.includes("1 standing decision"), memory.loaded.notes.join("; "));
});

test("a line goes to the top of Status, and nothing else in the note moves", () => {
  const day = new Date(2026, 2, 5);
  assert.equal(addStatus(NOTE, "coats added.", day), NOTE.replace("2026-01-02", "2026-03-05").replace("- 1 Jan: opened.", "- 5 Mar (Stolos): coats added.\n- 1 Jan: opened."));
  assert.equal(addStatus("# A\n\n## Status (short)\n\n- old\n", "new", day), "# A\n\n## Status (short)\n\n- 5 Mar (Stolos): new\n- old\n");
  assert.equal(addStatus("# A\n\n## Next\n- b\n", "new", day), "# A\n\n## Status\n- 5 Mar (Stolos): new\n\n## Next\n- b\n");
  assert.equal(addStatus("# A", "new", day), "# A\n\n## Status\n- 5 Mar (Stolos): new\n");
  assert.equal(addStatus("", "new", day), "## Status\n- 5 Mar (Stolos): new\n");
});

test("a saved note is one line without secrets, once, with the file's own permissions", () => {
  const file = path.join(vault, "projects", "shop.md");
  fs.chmodSync(file, 0o600);
  const first = saveNote("  Hats:\n## Next\n- password=hunter22 is\tneeded ", file);
  assert.deepEqual(first, { saved: "Hats: ## Next - password=[redacted] is needed", answer: "Saved in shop.md." });
  const text = fs.readFileSync(file, "utf8");
  assert.match(text, /^## Status\n- \d+ \w{3} \(Stolos\): Hats: ## Next - password=\[redacted\] is needed\n- 1 Jan: opened\.$/m);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(saveNote("Hats: ## Next - password=hunter22 is needed", file).answer, "That is already in the note.");
  assert.match(saveNote("x".repeat(401), file).answer, /^Not saved: keep it to one line/);
  assert.match(saveNote("x", null).answer, /has no note/);
  assert.equal(fs.readFileSync(file, "utf8"), text);
});

test("a kept lesson goes through Fleet to the list of the vault in use", async () => {
  script("lessons.py", "import os, sys\nopen(" + JSON.stringify(path.join(root, "call")) + ", 'w').write('|'.join(sys.argv[1:] + [os.environ.get('HARNESS_LESSONS', '-')]))\n");
  await keepLesson(" measure  twice ", vault);
  assert.equal(fs.readFileSync(path.join(root, "call"), "utf8"), "add|measure twice|" + path.join(vault, "lessons.md"));
  await assert.rejects(keepLesson("x".repeat(241), vault), /at most 240 characters/);
  await assert.rejects(keepLesson("  ", vault), /Nothing to keep/);
  fs.rmSync(fleet, { recursive: true });
  await assert.rejects(keepLesson("measure twice", vault), /Fleet is not on this computer/);
});

test("a lesson Fleet pushes out of its short list is kept for the picker", async () => {
  write(path.join(vault, "lessons.md"), "# Top lessons\n\n- [1x, 2026-01-01] First old lesson here.\n- [1x, 2026-01-02] Second old lesson here.\n");
  script(
    "lessons.py",
    "import os, sys\nfrom pathlib import Path\nf = Path(os.environ['HARNESS_LESSONS'])\nlines = [l for l in f.read_text().splitlines() if l.startswith('- ')]\nlines = ['- [1x, 2026-02-01] ' + sys.argv[2]] + lines[:1]\nf.write_text('# Top lessons\\n\\n' + '\\n'.join(lines) + '\\n')\n",
  );
  await keepLesson("A new lesson here.", vault);
  assert.doesNotMatch(fs.readFileSync(path.join(vault, "lessons.md"), "utf8"), /Second old lesson here/);
  assert.match(fs.readFileSync(path.join(vault, "lessons-archive.md"), "utf8"), /Second old lesson here/);
});
