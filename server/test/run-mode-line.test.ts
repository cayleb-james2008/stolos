// He changes his mind twice while it works: the chat has one line, and it is true.
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip } from "./run-harness.ts";

test("the line about the mode names what the work started in and what he has now, and goes when they match", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { hang: true }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  const lines = () => f.of("notice").filter((n) => n.about === "mode").map((n) => n.text);
  for (const mode of ["ask", "full-access"]) await f.runs.setConfig(f.id, "mode", mode);
  assert.equal(lines().at(-1), "Whole computer starts with your next message. What is running now goes on with Auto; Stop ends it.");
  await f.runs.setConfig(f.id, "mode", "auto");
  assert.equal(lines().at(-1), "", "back where it began: no line");
  f.runs.cancel(f.id);
  await f.until(() => f.of("turn.ended").length, "the end");
});
