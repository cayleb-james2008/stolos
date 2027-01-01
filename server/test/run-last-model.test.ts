// A new run starts with what he picked last: the model, and the thinking level that goes with it.
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip } from "./run-harness.ts";

const connections = {
  list: async () => ["chatgpt", "opencode-go"].map((id) => ({ id, name: id, state: "ready" })),
  fxModel: (_service: string, model: string) => ({ provider: "codex", model }),
  fxSettings: async () => ({ json: { providers: {}, models: {} }, env: [] }),
};

test("a new run has the model and thinking level he picked last, wherever he picked them", { skip }, async (t) => {
  const f = await fixture(t, { connections: connections as never });
  const made = async () => {
    const { connection, model, effort } = (await f.runs.create(f.projectId)).session;
    return { connection, model, effort };
  };
  await f.runs.setModel(f.id, { connection: "chatgpt", model: "gpt-6-luna", effort: "high" });
  await f.runs.setConfig(f.id, "effort", "low");
  assert.deepEqual(await made(), { connection: "chatgpt", model: "gpt-6-luna", effort: "low" });

  // While it works too.
  await f.runs.prompt(f.id, f.script({ do: [{ hang: true }] }));
  await f.until(() => f.notes("prompt").length, "the work");
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free" });
  await f.runs.setConfig(f.id, "effort", "medium");
  assert.deepEqual(await made(), { connection: "opencode-go", model: "free", effort: "medium" });
  f.runs.cancel(f.id);
  await f.until(() => f.of("turn.ended")[0], "the end");

  // A thinking level changed on a run of another model does not change which model is next.
  const other = (await f.runs.create(f.projectId)).session.id;
  await f.runs.setModel(f.id, { connection: "chatgpt", model: "gpt-6-sol", effort: "high" });
  await f.runs.setConfig(other, "effort", "low");
  assert.deepEqual(await made(), { connection: "chatgpt", model: "gpt-6-sol", effort: "high" });
});
