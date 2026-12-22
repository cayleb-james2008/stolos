// The start screen's next points come from the project's own note, and only from its Next section.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { boot, request } from "./server-kit.ts";

test("the next points come from the project's note, open ones only", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-next-")));
  const vault = path.join(root, "vault");
  const fleet = path.join(root, "fleet");
  const withNote = path.join(root, "shop");
  const without = path.join(root, "office");
  for (const dir of [path.join(vault, "projects"), path.join(fleet, "scripts"), withNote, without]) fs.mkdirSync(dir, { recursive: true });
  const note = path.join(vault, "projects", "shop.md");
  fs.writeFileSync(note, "# Shop\n\n## Next\n- Coats.\n- [x] Expand to boots.\n- Fix the checkout total.\n- Done: old sign.\n\n## Log\n- Not a next point.\n");
  const hook = `import json, sys\ncwd = json.load(sys.stdin)["cwd"]\ntext = "PROJECT NOTE shop (${note}):\\n# Shop\\n" if cwd == ${JSON.stringify(withNote)} else ""\nprint(json.dumps({"hookSpecificOutput": {"additionalContext": text}}))\n`;
  fs.writeFileSync(path.join(fleet, "scripts", "decisions_hook.py"), hook);
  const before = process.env.FLEET_IDE_FLEET_REPO;
  process.env.FLEET_IDE_FLEET_REPO = fleet;
  const { runs, store, server, port } = await boot();
  try {
    store.setVaultPath(vault);
    const one = store.addProject(withNote);
    const two = store.addProject(without);
    const headers = { host: "127.0.0.1:" + port };
    const withPoints = await request(port, "GET", "/api/projects/" + one.id + "/next", { headers });
    assert.equal(withPoints.status, 200);
    assert.deepEqual(JSON.parse(withPoints.text), { points: ["Coats.", "Fix the checkout total."] });
    const noNote = await request(port, "GET", "/api/projects/" + two.id + "/next", { headers });
    assert.equal(noNote.status, 200);
    assert.deepEqual(JSON.parse(noNote.text), { points: [] });
    assert.equal((await request(port, "GET", "/api/projects/nope/next", { headers })).status, 404);
  } finally {
    await runs.dispose();
    server.close();
    if (before === undefined) delete process.env.FLEET_IDE_FLEET_REPO;
    else process.env.FLEET_IDE_FLEET_REPO = before;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
