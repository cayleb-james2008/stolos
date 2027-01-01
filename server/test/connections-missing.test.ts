// A connection whose program is not on this computer says so; it is not merely signed out.
import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Connections } from "../src/connections.ts";

test("a program that is not on the computer is said to be missing, not signed out", async (t) => {
  const root = await mkdtemp(join(process.env.TMPDIR || tmpdir(), "stolos-missing-"));
  const [home, bin] = [join(root, "home"), join(root, "bin")];
  await mkdir(home);
  await mkdir(bin);
  await writeFile(join(bin, "fx"), `#!/bin/sh\necho '{"models":[]}'\n`);
  await chmod(join(bin, "fx"), 0o755);
  const before = { HOME: process.env.HOME, PATH: process.env.PATH };
  Object.assign(process.env, { HOME: home, PATH: bin });
  t.after(async () => { Object.assign(process.env, before); await rm(root, { recursive: true, force: true, maxRetries: 5 }); });
  const connections = new Connections({ dataDir: join(root, "data"), version: "1.2.3" });
  const list = await connections.list();
  const by = (id: string) => list.find((entry) => entry.id === id)!;
  const [opencode, gemini, chatgpt] = [by("opencode"), by("gemini"), by("chatgpt")];
  assert.deepEqual([opencode.state, opencode.missing, opencode.note], ["signed-out", true, "Install OpenCode and sign in to a provider."]);
  assert.deepEqual([gemini.missing, gemini.note], [true, "Install Gemini CLI, then run `gemini` once to sign in with Google."]);
  // fx is here and he has not signed in.
  assert.deepEqual([chatgpt.state, chatgpt.missing], ["signed-out", undefined]);
});
