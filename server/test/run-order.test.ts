// The run list holds still: only his message or the end of a piece of work moves a run up in it.
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip } from "./run-harness.ts";

const connections = {
  list: async () => [{ id: "chatgpt", name: "chatgpt", state: "ready" }],
  fxModel: (_service: string, model: string) => ({ provider: "codex", model }),
  fxSettings: async () => ({ json: { providers: {}, models: {} }, env: [] }),
};

const later = () => new Promise((done) => setTimeout(done, 5));

test("a new name, mode, thinking or model does not move a run; his message and the end of the work do", { skip }, async (t) => {
  const f = await fixture(t, { connections: connections as never });
  await f.go("Say hello.");
  const at = () => f.store.getSession(f.id)!.updatedAt;
  const still = at();
  await later();
  await f.runs.rename(f.id, "Another name");
  await f.runs.setConfig(f.id, "mode", "ask");
  await f.runs.setConfig(f.id, "effort", "low");
  await f.runs.setModel(f.id, { connection: "chatgpt", model: "gpt-6-luna", effort: "medium" });
  assert.equal(at(), still, "nothing was said and nothing was done");

  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { sleep: 900 }] }));
  const sent = at();
  assert.ok(sent > still, "his message");
  await f.until(() => f.of("message.delta").some((d) => d.text === "working"), "the work");
  await later();
  await f.runs.setConfig(f.id, "mode", "auto");
  await f.runs.rename(f.id, "A third name");
  assert.equal(at(), sent, "not while it works either");
  await f.runs.steer(f.id, "and this too");
  const added = at();
  assert.ok(added > sent, "what he adds is his message");
  await f.until(() => f.of("turn.ended").length === 2, "the end");
  assert.ok(at() > added, "the end of the work");
});
