// Helpers by job: small to look things up, the middle one to build, the chat's own to review, and no guessed names.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { bundled } from "../src/model-catalog.ts";
import { splitRequest, reviewRequest } from "../src/run/crew.ts";
import { helperModels, SIZES } from "../src/run/helper-models.ts";
import { Helpers, type Helper } from "../src/run/helpers.ts";
import { writeProfiles } from "../src/run/prompt.ts";
import { claudeRun } from "./claude-kit.ts";
import { fixture, skip } from "./run-harness.ts";

const catalog = (connection: string) => bundled(connection === "chatgpt" ? "codex" : connection);
const dir = (t: { after: (fn: () => unknown) => void }) => {
  const made = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "stolos-helpers-"));
  t.after(() => fs.rmSync(made, { recursive: true, force: true, maxRetries: 5 }));
  return made;
};

test("every model the sizes name is still in the catalog", () => {
  for (const [connection, sizes] of Object.entries(SIZES)) {
    const known = new Set(catalog(connection).map((m) => m.id));
    for (const id of [...sizes.small, ...sizes.middle, ...(sizes.large === "*" ? [] : sizes.large)]) assert.ok(known.has(id), connection + ": " + id);
  }
});

test("a helper gets a smaller model of the chat's own connection, or none", () => {
  const pick = (connection: string, chat: string) => helperModels(connection, chat, catalog(connection));
  assert.deepEqual(pick("chatgpt", "gpt-6.1-terra"), { scout: "gpt-6-luna" });
  assert.deepEqual(pick("google", "gemini-4-neon"), { scout: "gemini-3.5-flash-lite", builder: "gemini-4-carbon" });
  assert.deepEqual(pick("google", "gemini-4-carbon"), { scout: "gemini-3.5-flash-lite" });
  assert.deepEqual(pick("google", "gemini-3.5-flash-lite"), {});
  assert.deepEqual(pick("opencode-go", "kimi-k3.1-pro"), { scout: "deepseek-v4.1-flash", builder: "glm-5.3" });
  // A model that answers at the service's other address gets helpers from that address: fx keeps a helper on the chat's.
  assert.deepEqual(pick("opencode-go", "grok-4.7"), { scout: "gpt-6-luna", builder: "muse-ember-1.1" });
  // A free chat never pays for a helper, and of a model nobody sized nothing is known to be smaller.
  const free = pick("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free");
  assert.deepEqual(free, { scout: "nvidia/nemotron-3.5-lightning:free" });
  assert.deepEqual(pick("openrouter", "recursive/flint-v1.1:free"), {});
  assert.deepEqual(pick("opencode-go", "hy4"), {});
  // Only what is connected.
  assert.deepEqual(helperModels("google", "gemini-4-neon", catalog("google").filter((m) => m.id !== "gemini-3.5-flash-lite")), { builder: "gemini-4-carbon" });
  assert.deepEqual(helperModels("claude", "opus", []), {});
});

test("fx reads each role's model from a profile written for that choice", (t) => {
  const root = dir(t);
  const read = (folder: string, role: string) => JSON.parse(fs.readFileSync(path.join(folder, role, "profile.json"), "utf8"));
  const big = writeProfiles(root, "google", { scout: "gemini-3.5-flash-lite", builder: "gemini-4-carbon" });
  const own = writeProfiles(root, "google", {});
  assert.notEqual(big, own);
  assert.equal(path.dirname(big), path.join(root, "agents"));
  assert.deepEqual([read(big, "scout").model, read(big, "builder").model, read(big, "reviewer").model], ["gemini-3.5-flash-lite", "gemini-4-carbon", undefined]);
  assert.deepEqual([read(own, "scout").model, read(own, "builder").model], [undefined, undefined]);
});

test("the words for big jobs name roles, never a model", (t) => {
  const root = dir(t);
  const files = [1, 2, 3].map((n) => ({ path: n + ".ts", status: "changed" as const, added: 9, removed: 0, binary: false, size: 1 }));
  const words = [reviewRequest(files, root, "claude/opus")!, splitRequest("1. Build the worktree manager module.\n2. Wire the helper roles up.\n3. Add swarm board API routes.", root, "claude/opus")!];
  assert.match(words[1]!, /a scout for finding, builders for the parts, one reviewer at the end/);
  for (const text of words) assert.doesNotMatch(text, /model|haiku|sonnet|opus|gpt-|gemini|claude\//i);
});

const call = (status: "pending" | "completed", rawInput: Record<string, unknown>, output = "") =>
  ({ toolCallId: "c", name: "subagent", title: "subagent", kind: "other", status, rawInput, content: output ? [{ type: "content", content: { type: "text", text: output } }] : [] }) as any;

test("a helper's model is named only once the engine said which one it runs on", (t) => {
  const home = dir(t);
  const seen: Helper[] = [];
  const helpers = new Helpers({ emit: (h) => seen.push(h), fxHome: home, sessionId: () => "parent1", watching: () => true, nameOf: (id) => id === "small-1" ? "Small One" : id });
  t.after(() => helpers.stopAll());
  // Not even when the agent asked for one.
  helpers.see(call("pending", { action: "message", agent: "s1", profile: "scout", model: "what-was-asked", message: "look" }));
  assert.equal(seen.at(-1)!.ran, undefined);
  fs.mkdirSync(path.join(home, "sessions", "v2", "child1"), { recursive: true });
  fs.writeFileSync(path.join(home, "sessions", "v2", "child1", "log.jsonl"), JSON.stringify({ kind: "item", type: "model_call", data: { model: "small-1" } }) + "\n");
  helpers.see(call("completed", { action: "message", agent: "s1" }, 'Subagent report from s1\n{"outcome":"completed","output":"found it","child_id":"child1"}'));
  assert.deepEqual([seen.at(-1)!.state, seen.at(-1)!.ran], ["done", "Small One"]);
});

test("Claude Code gets a model for each role, and says which one a helper ran on", { skip }, async (t) => {
  const f = await claudeRun(t);
  const role = (name: string) => /^model: (.*)$/m.exec(fs.readFileSync(path.join(f.own, "config", "agents", name + ".md"), "utf8"))?.[1];
  await f.go({ do: [{ helpers: [{ name: "Look", role: "scout", task: "a", output: "Found a." }] }] });
  // A chat on Haiku: nothing dearer than that for building.
  assert.deepEqual([role("scout"), role("builder"), role("reviewer")], ["haiku", "inherit", "inherit"]);
  assert.equal(f.of("helper").findLast((h) => h.name === "Look")!.ran, "Haiku 5.5");
  f.store.updateSession(f.id, { model: "opus" });
  await f.go({ do: [{ say: "ok" }] });
  assert.deepEqual([role("scout"), role("builder"), role("reviewer")], ["haiku", "sonnet", "inherit"]);
});

test("an fx chat's box holds the profiles for its own model", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("Hello");
  const made = path.join(f.data, "agents");
  assert.ok(fs.readdirSync(made).some((key) => fs.existsSync(path.join(made, key, "scout", "profile.json"))));
});
