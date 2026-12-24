// A free model that is withdrawn, refuses or stops answering is replaced by another free model by itself,
// never by a paid or metered model; with none left the turn stops cleanly and says so.
import test from "node:test";
import assert from "node:assert/strict";
import type { Connections } from "../src/connections.ts";
import { fixture, skip } from "./run-harness.ts";

const WITHDRAWN = "API request failed · HTTP 400 · opencode-go: Model free-old-free has been deprecated. Use free-new-free instead.";
const REFUSED = "API request failed · HTTP 400 · opencode-go: This model refused the request.";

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

test("a free model that is withdrawn moves to another free model and carries on", { skip }, async (t) => {
  const s = services([
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("free-old-free", "Free Old", true), m("free-new-free", "Free New", true), m("glm-9", "GLM-9")] },
    { id: "openrouter", name: "OpenRouter", state: "ready", models: [m("paid/one", "Paid One")] },
  ]);
  const f = await fixture(t, { connections: s });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free-old-free" });
  const { result, end } = await f.go({ do: [{ once: "withdrawn-switch", do: [{ refusal: WITHDRAWN }], else: [{ say: "Done." }] }] });
  assert.notEqual(result.word, "STOPPED", result.reason);
  assert.equal(end.stopReason, "end_turn");
  assert.equal(f.of("notice").at(-1).text, "OpenCode Go was withdrawn. Going on with Free New.");
  const now = f.store.getSession(f.id)!;
  assert.deepEqual([now.connection, now.model], ["opencode-go", "free-new-free"]);
});

test("a free model that refuses moves to a free model of another connected service", { skip }, async (t) => {
  const s = services([
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("free-old-free", "Free Old", true)] },
    { id: "openrouter", name: "OpenRouter", state: "ready", models: [m("free/or-new:free", "OpenRouter Free", true), m("paid/one", "Paid One")] },
  ]);
  const f = await fixture(t, { connections: s });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free-old-free" });
  const { result, end } = await f.go({ do: [{ once: "refused-switch", do: [{ refusal: REFUSED }], else: [{ say: "Done." }] }] });
  assert.notEqual(result.word, "STOPPED", result.reason);
  assert.equal(end.stopReason, "end_turn");
  assert.equal(f.of("notice").at(-1).text, "OpenCode Go refused the request. Going on with OpenRouter Free.");
  const now = f.store.getSession(f.id)!;
  assert.deepEqual([now.connection, now.model], ["openrouter", "free/or-new:free"]);
});

test("a free model that stops answering moves to another free model", { skip }, async (t) => {
  const s = services([
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("free-old-free", "Free Old", true), m("free-new-free", "Free New", true)] },
  ]);
  const f = await fixture(t, { connections: s });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free-old-free" });
  const { result, end } = await f.go({ do: [{ once: "stalled", do: [{ fail: "The model service closed the connection." }], else: [{ say: "Done." }] }] });
  assert.notEqual(result.word, "STOPPED", result.reason);
  assert.equal(end.stopReason, "end_turn");
  assert.equal(f.of("notice").at(-1).text, "OpenCode Go stopped answering. Going on with Free New.");
  assert.equal(f.store.getSession(f.id)!.model, "free-new-free");
});

test("a free model whose engine dies moves to another free model", { skip }, async (t) => {
  const s = services([
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("free-old-free", "Free Old", true), m("free-new-free", "Free New", true)] },
  ]);
  const f = await fixture(t, { connections: s });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free-old-free" });
  const { result, end } = await f.go({ do: [{ once: "died", do: [{ exit: true }], else: [{ say: "Done." }] }] });
  assert.notEqual(result.word, "STOPPED", result.reason);
  assert.equal(end.stopReason, "end_turn");
  assert.equal(f.of("notice").at(-1).text, "OpenCode Go stopped answering. Going on with Free New.");
  assert.equal(f.store.getSession(f.id)!.model, "free-new-free");
});

test("it never falls back to a paid or metered model", { skip }, async (t) => {
  const s = services([
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("free-old-free", "Free Old", true), m("glm-9", "GLM-9")] },
    { id: "openrouter", name: "OpenRouter", state: "ready", models: [m("paid/one", "Paid One")] },
    { id: "chatgpt", name: "ChatGPT", state: "ready", models: [m("gpt-6-sol", "GPT-6 Sol")] },
    { id: "claude", name: "Claude", state: "ready", models: [m("haiku", "Haiku")] },
  ]);
  const f = await fixture(t, { connections: s });
  // A paid model used last in another run must not pull the fallback to a paid model either.
  const other = (await f.runs.create(f.projectId)).session.id;
  await f.runs.setModel(other, { connection: "openrouter", model: "paid/one" });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free-old-free" });
  const { result, end } = await f.go({ do: [{ refusal: WITHDRAWN }] });
  assert.equal(result.word, "STOPPED");
  assert.equal(end.stopReason, "refusal");
  assert.ok(!f.of("notice").some((n: any) => /Going on with/.test(n.text)), "no switch notice");
  const now = f.store.getSession(f.id)!;
  assert.deepEqual([now.connection, now.model], ["opencode-go", "free-old-free"]);
});

test("when no free model is left it stops cleanly and says so", { skip }, async (t) => {
  const s = services([
    { id: "opencode-go", name: "OpenCode Go", state: "ready", models: [m("free-old-free", "Free Old", true)] },
    { id: "openrouter", name: "OpenRouter", state: "ready", models: [m("paid/one", "Paid One")] },
  ]);
  const f = await fixture(t, { connections: s });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free-old-free" });
  const { result, end } = await f.go({ do: [{ refusal: WITHDRAWN }] });
  assert.equal(result.word, "STOPPED");
  assert.equal(end.stopReason, "refusal");
  assert.equal(f.of("notice").at(-1).text, "OpenCode Go was withdrawn. No other free model is connected, so the run stopped.");
  assert.equal(f.of("turn.ended").length, 1);
});
