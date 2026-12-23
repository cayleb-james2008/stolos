// Step 5 of the agent's instructions: a written description named in the request is read once more at the end.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions } from "../src/run/prompt.ts";

test("the agent reads a written description named in the request once more before finishing", () => {
  const text = instructions(true);
  const step5 = text.slice(text.indexOf("5. Before you finish"));
  assert.match(step5, /written description/i);
  assert.match(step5, /read it from top to bottom/i);
  assert.match(step5, /every sentence against what you built/i);
  assert.match(step5, /only when the request names such a file/i);
});
