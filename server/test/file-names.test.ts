// "@" in the message box: a project's files by name. Never a secret or an ignored one, and quick in a big folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { boot, request } from "./server-kit.ts";

const write = (root: string, rel: string, text = "x\n") => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

async function project(t: TestContext, fill: (root: string, outside: string) => void) {
  const ctx = await boot();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-at-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-at-out-"));
  t.after(async () => {
    await ctx.runs.dispose();
    ctx.server.close();
    for (const dir of [root, outside, ctx.dir]) fs.rmSync(dir, { recursive: true, force: true });
  });
  fill(root, outside);
  const headers = { host: `127.0.0.1:${ctx.port}`, "content-type": "application/json" };
  const added = await request(ctx.port, "POST", "/api/projects", { headers, body: JSON.stringify({ path: root }) });
  const id = JSON.parse(added.text).project.id as string;
  return async (q: string): Promise<string[]> => {
    const res = await request(ctx.port, "GET", `/api/projects/${id}/files?q=${encodeURIComponent(q)}`, { headers });
    assert.equal(res.status, 200, res.text);
    return JSON.parse(res.text).files;
  };
}

const NEVER = [".env", ".env.local", "secrets/token.txt", "id_rsa", "alias.txt", "way-out.txt"];
function secrets(root: string, outside: string) {
  for (const rel of [".env", ".env.local", "secrets/token.txt", "id_rsa"]) write(root, rel);
  write(outside, "escape.txt");
  fs.symlinkSync(path.join(root, ".env"), path.join(root, "alias.txt"));
  fs.symlinkSync(path.join(outside, "escape.txt"), path.join(root, "way-out.txt"));
}

test("in a git project: names by best match, changed ones first, never a secret or an ignored file", async (t) => {
  const files = await project(t, (root, outside) => {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
    write(root, ".gitignore", "ignored.log\nbuild/\n");
    write(root, "src/app.ts");
    write(root, "src/routes.ts");
    write(root, "notes/old-app.md");
    git("init", "-q");
    git("add", ".gitignore", "src", "notes");
    git("-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qm", "init");
    write(root, "src/App.test.ts");
    write(root, "ignored.log");
    write(root, "build/app.js");
    write(root, "node_modules/app/index.js");
    write(root, "my notes.md");
    secrets(root, outside);
  });
  assert.deepEqual(await files("app"), ["src/App.test.ts", "src/app.ts", "notes/old-app.md"]);
  assert.deepEqual(await files("app.ts"), ["src/app.ts", "src/App.test.ts"], "the whole name beats the rest");
  assert.deepEqual(await files("src/rou"), ["src/routes.ts"], "a piece of the path");
  assert.equal((await files("rts"))[0], "src/routes.ts", "letters in order, in the name before the path");
  assert.deepEqual(await files("types/node"), [], "a package name is not a file");
  const all = await files("");
  assert.deepEqual(all.slice(0, 2).sort(), ["my notes.md", "src/App.test.ts"], "what is new or changed comes first");
  for (const name of [...NEVER, "ignored.log", "build/app.js", "node_modules/app/index.js"]) assert.ok(!all.includes(name), name);
  for (const q of ["env", "token", "rsa", "alias", "way", "ignored", "build", "index"]) assert.deepEqual((await files(q)).filter((f) => f !== "src/App.test.ts"), [], q);
});

test("in a folder without git: its files, without secrets, downloaded packages or hidden folders", async (t) => {
  const files = await project(t, (root, outside) => {
    write(root, "plan.md");
    write(root, "a/b/plan-old.md");
    write(root, "node_modules/plan/index.js");
    write(root, ".cache/plan.bin");
    secrets(root, outside);
  });
  assert.deepEqual(await files(""), ["plan.md", "a/b/plan-old.md"]);
  assert.deepEqual(await files("nothing like it"), []);
});

test("a folder with 50,000 files answers quickly", async (t) => {
  const files = await project(t, (root) => {
    for (let d = 0; d < 500; d++) {
      fs.mkdirSync(path.join(root, "d" + d));
      for (let i = 0; i < 100; i++) fs.closeSync(fs.openSync(path.join(root, "d" + d, "file" + i + ".ts"), "w"));
    }
    write(root, "d499/needle.ts");
    execFileSync("git", ["init", "-q"], { cwd: root });
  });
  let began = Date.now();
  assert.deepEqual(await files("needle"), ["d499/needle.ts"]);
  const first = Date.now() - began;
  began = Date.now();
  assert.equal((await files("file9")).length, 30);
  const next = Date.now() - began;
  t.diagnostic(`first ${first} ms, next ${next} ms`);
  assert.ok(first < 4000, "first " + first);
  assert.ok(next < 500, "next " + next);
});
