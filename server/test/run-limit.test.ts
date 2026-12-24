// A used-up plan goes on with another model by itself, or leaves today's card when nothing is left.
import test from "node:test";
import assert from "node:assert/strict";
import type { Connections } from "../src/connections.ts";
import { fixture, skip, goodEdit } from "./run-harness.ts";

const WHY = "API request failed · HTTP 402 · FreeUsageLimitError: OpenCode Go: the free usage limit is used up. It resets at 21:06 on Monday 21 December.";
const OTHER = "API request failed · HTTP 402 · FreeUsageLimitError: OpenRouter: the free usage limit is used up. It resets at 09:00 on Tuesday 22 December.";
const SAID = "OpenCode Go: the free usage limit is used up. It resets at 21:06 on Monday 21 December.";
const OTHER_SAID = "OpenRouter: the free usage limit is used up. It resets at 09:00 on Tuesday 22 December.";

type Model = { id: string; name: string; free: boolean };
type Service = { id: string; name: string; state: "ready" | "needs-key" | "signed-out" | "error"; models: Model[] };
const m = (id: string, name: string, free = false): Model => ({ id, name, free });

function services(list: Service[]) {
  const connections = {
    list: async () => list.map((s) => ({ ...s, models: s.models.map((x) => ({ ...x, efforts: [], context: null, pictures: false })) })),
    fxSettings: async () => ({ json: { provider: "codex", marker: "stolos-settings" }, env: [] }),
    fxModel: (c: string, model: string) => ({ provider: c === "chatgpt" ? "codex" : c + "-chat", model }),
    proxy: async () => {},
  } as unknown as Connections;
  return connections;
}

test("a used-up plan goes on with a free model of another service", { skip }, async (t) => {
  const s = services([
    { id: "chatgpt", name: "ChatGPT", state: "ready", models: [m("gpt-6-sol", "GPT-6 Sol")] },
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("glm-9", "GLM-9")] },
    { id: "openrouter", name: "OpenRouter", state: "ready", models: [m("free-one", "Free One", true)] },
  ]);
  const f = await fixture(t, { connections: s });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "glm-9" });
  const other = (await f.runs.create(f.projectId)).session.id;
  await f.runs.setModel(other, { connection: "chatgpt", model: "gpt-6-sol" });
  // Pick the first run's model again, so his default is that one and the other run stays the last other service.
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "glm-9" });
  const before = f.store.state.settings?.model;
  const { result, end } = await f.go({ do: [{ once: "first-limit", do: [{ refusal: WHY }], else: [{ say: "Done." }] }] });
  assert.notEqual(result.word, "STOPPED", result.reason);
  assert.equal(result.limit, undefined);
  assert.equal(end.stopReason, "end_turn");
  assert.equal(f.of("turn.ended").length, 1);
  assert.equal(f.notes("prompt").length, 2);
  assert.equal(f.of("notice").at(-1).text, "OpenCode Go is used up until 21:06 on Monday 21 December. Going on with Free One.");
  const now = f.store.getSession(f.id)!;
  assert.deepEqual([now.connection, now.model], ["openrouter", "free-one"]);
  assert.deepEqual(f.store.state.settings?.model, before);
});

test("only a model that costs money is left, so today's card stays", { skip }, async (t) => {
  const s = services([
    { id: "chatgpt", name: "ChatGPT", state: "signed-out", models: [m("free-x", "Free X", true)] },
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("glm-9", "GLM-9")] },
    { id: "openrouter", name: "OpenRouter", state: "ready", models: [m("paid-one", "Paid One")] },
  ]);
  const f = await fixture(t, { connections: s });
  const other = (await f.runs.create(f.projectId)).session.id;
  await f.runs.setModel(other, { connection: "openrouter", model: "paid-one" });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "glm-9" });
  const { result, end } = await f.go({ do: [{ refusal: WHY }] });
  assert.equal(result.word, "STOPPED");
  assert.equal(result.line, SAID);
  assert.equal(result.limit, true);
  assert.equal(end.stopReason, "refusal");
  assert.equal(f.notes("prompt").length, 1);
  assert.ok(!f.of("notice").some((n: any) => /Going on with/.test(n.text)));
  assert.equal(f.store.getSession(f.id)!.connection, "opencode-go");
});

test("when both models are used up the turn ends with today's card", { skip }, async (t) => {
  const s = services([
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("glm-9", "GLM-9")] },
    { id: "openrouter", name: "OpenRouter", state: "ready", models: [m("free-one", "Free One", true)] },
  ]);
  const f = await fixture(t, { connections: s });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "glm-9" });
  const { result, end } = await f.go({ do: [{ once: "both-limit", do: [{ refusal: WHY }], else: [{ refusal: OTHER }] }] });
  assert.equal(result.word, "STOPPED");
  assert.equal(result.line, OTHER_SAID);
  assert.equal(result.limit, true);
  assert.equal(end.stopReason, "refusal");
  assert.equal(f.of("turn.ended").length, 1);
  assert.equal(f.notes("prompt").length, 2);
  assert.deepEqual(f.of("notice").map((n: any) => n.text), [
    "OpenCode Go is used up until 21:06 on Monday 21 December. Going on with Free One.",
    "OpenRouter is used up until 09:00 on Tuesday 22 December. No other free model is connected, so the run stopped.",
  ]);
});

test("work already done is continued with a short line instead of the message again", { skip }, async (t) => {
  const s = services([
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("glm-9", "GLM-9")] },
    { id: "openrouter", name: "OpenRouter", state: "ready", models: [m("free-one", "Free One", true)] },
  ]);
  const f = await fixture(t, { connections: s });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "glm-9" });
  const { result } = await f.go({ do: [{ once: "worked-limit", do: [goodEdit, { refusal: WHY }], else: [{ say: "Done." }] }] });
  assert.notEqual(result.word, "STOPPED", result.reason);
  assert.equal(f.notes("prompt").length, 2);
  assert.equal(f.notes("prompt")[1].text, "The model was changed. Go on where you stopped.");
  assert.equal(f.store.getSession(f.id)!.model, "free-one");
});
