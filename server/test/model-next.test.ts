// What he picks while it works is for his next message: the running turn is left alone.
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip, type Fixture } from "./run-harness.ts";

const connections = {
  list: async () => ["chatgpt", "opencode-go"].map((id) => ({ id, name: id, state: "ready" })),
  fxModel: (service: string, model: string) => ({ provider: service === "chatgpt" ? "codex" : service, model }),
  fxSettings: async () => ({ json: { providers: {}, models: {} }, env: [] }),
};
const FIRST = { connection: "chatgpt", model: "gpt-6-luna" };
const started = (f: Fixture) => f.notes().filter((n) => n.kind === "session/new" || n.kind === "session/resume").map((n) => n.argv.slice(3).join(" "));
const saved = (f: Fixture, store = f.store) => {
  const { connection, model, effort, next } = store.getSession(f.id)!;
  return { connection, model, effort, next };
};

async function working(t: Parameters<typeof fixture>[0]) {
  const f = await fixture(t, { connections: connections as never });
  await f.runs.setModel(f.id, FIRST);
  await f.runs.prompt(f.id, f.script({ do: [{ hang: true }] }));
  await f.until(() => f.notes("prompt").length, "the prompt");
  const before = f.notes("config").length;
  return { f, told: () => f.notes("config").length - before };
}
async function stop(f: Fixture) {
  f.runs.cancel(f.id);
  await f.until(() => f.of("turn.ended")[0], "the end");
}

test("a model picked while it works leaves the turn alone and answers his next message", { skip }, async (t) => {
  const { f, told } = await working(t);
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free" });
  assert.deepEqual(saved(f), { ...FIRST, effort: undefined, next: { connection: "opencode-go", model: "free" } });
  assert.equal(told(), 0);
  assert.equal(started(f).length, 1);
  await stop(f);
  await f.go("hello");
  assert.deepEqual(started(f), ["--provider codex --model gpt-6-luna", "--provider opencode-go --model free"]);
  assert.deepEqual(saved(f), { connection: "opencode-go", model: "free", effort: undefined, next: undefined });
});

test("picked twice and then thinking: the last pick of each counts", { skip }, async (t) => {
  const { f, told } = await working(t);
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free" });
  await f.runs.setModel(f.id, { connection: "chatgpt", model: "gpt-6-sol", effort: "low" });
  await f.runs.setConfig(f.id, "effort", "high");
  assert.equal(told(), 0);
  await stop(f);
  await f.go("hello");
  assert.deepEqual(saved(f), { connection: "chatgpt", model: "gpt-6-sol", effort: "high", next: undefined });
  // Same service, so the engine that is running is told; only his last picks reach it.
  assert.deepEqual(f.notes("config").slice(-3).map((n) => [n.id, n.value]), [["provider", "codex"], ["model", "gpt-6-sol"], ["effort", "high"]]);
});

test("a pick made while it works is still there after Stolos restarts", { skip }, async (t) => {
  const { f } = await working(t);
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free" });
  await f.runs.dispose();
  const again = f.make();
  assert.equal(saved(f, again.store).next?.model, "free");
  const ended: unknown[] = [];
  again.runs.subscribe((ev) => ev.type === "turn.ended" && ended.push(ev));
  await again.runs.prompt(f.id, "hello");
  await f.until(() => ended.length, "the end");
  assert.equal(started(f).at(-1), "--provider opencode-go --model free");
  assert.deepEqual(saved(f, again.store), { connection: "opencode-go", model: "free", effort: undefined, next: undefined });
});
