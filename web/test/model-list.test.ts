import assert from "node:assert/strict";
import test from "node:test";
import { modelList, remember, stepEffort } from "../src/lib/model-list.ts";
import { matchShortcut } from "../src/app/useAppShortcuts.ts";
import type { ConnectionInfo } from "../src/lib/types.ts";

const model = (id: string, name: string) => ({ id, name, efforts: ["low", "high"], context: null, pictures: true, free: false });
const connections: ConnectionInfo[] = [
  { id: "chatgpt", name: "ChatGPT", state: "ready", models: [model("luna", "GPT-6 Luna"), model("sol", "GPT-6 Sol")] },
  { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [model("glm", "GLM 5.4")], usage: [{ label: "This month", percent: 91 }] },
  { id: "openrouter", name: "OpenRouter", state: "needs-key", models: [] },
];
const names = (groups: ReturnType<typeof modelList>) => groups.map((g) => [g.title, g.rows.map((r) => r.name)]);

test("favourites and recent models come first, each model once, and only signed-in services follow", () => {
  const groups = modelList(connections, "", ["opencode-go/glm"], ["opencode-go/glm", "chatgpt/sol", "gone/old"]);
  assert.deepEqual(names(groups), [["Favourites", ["GLM 5.4"]], ["Recent", ["GPT-6 Sol"]], ["ChatGPT", ["GPT-6 Luna"]]]);
  assert.equal(groups[0]!.rows[0]!.note, "OpenCode Go");
  assert.equal(modelList(connections, "", [], [])[1]!.note, "91% used");
});

test("every typed word has to be in the model or its service", () => {
  assert.deepEqual(names(modelList(connections, "chat sol", [], [])), [["ChatGPT", ["GPT-6 Sol"]]]);
  assert.deepEqual(modelList(connections, "nothing", [], []), []);
});

test("a free model says so once", () => {
  const free: ConnectionInfo[] = [{ id: "opencode", name: "OpenCode", state: "ready", models: [
    { ...model("a", "Nemotron 3.5 Super VL Free · OpenCode"), free: true }, { ...model("b", "Hy4 (free)"), free: true }, { ...model("c", "Freeform 2"), free: true }, model("d", "Sugar Free"),
  ] }];
  assert.deepEqual(modelList(free, "", [], [])[0]!.rows.map((r) => [r.name, r.note]), [["Nemotron 3.5 Super VL · OpenCode", "Free"], ["Hy4", "Free"], ["Freeform 2", "Free"], ["Sugar Free", ""]]);
  // Among the ones he used last the mark is the service, so the name keeps the word; and typing it still finds them.
  assert.equal(modelList(free, "", [], ["opencode/b"])[0]!.rows[0]!.name, "Hy4 (free)");
  assert.equal(modelList(free, "nemotron free", [], [])[0]!.rows.length, 1);
});

test("what he used last moves to the front", () => {
  assert.deepEqual(remember(["a", "b"], "b"), ["b", "a"]);
});

test("thinking steps stop at both ends", () => {
  assert.equal(stepEffort(["low", "high"], "high", 1), "high");
  assert.equal(stepEffort(["low", "high"], "high", -1), "low");
  assert.equal(stepEffort(["low", "high"], "", 1), "low");
});

test("Ctrl+' opens the models", () => {
  assert.equal(matchShortcut({ key: "'", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }, false), "models");
});
