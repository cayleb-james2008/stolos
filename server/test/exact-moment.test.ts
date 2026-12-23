// A value the request reads or saves at a certain moment is decided only at that moment, on every write path:
// the read at execution decides the snapshot, never bytes kept from the preview. A file changed while the write
// waited is restored to the bytes read when the write ran, not to the preview's bytes.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("a file changed while the write waited keeps the bytes read at execution, not the preview", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /that moment is the only thing that decides/i);
  assert.match(step2, /never save, stage, copy or reuse bytes from the preview/i);
  assert.match(step2, /delete the old path/i);
  assert.match(step2, /changed while the write waited/i);
  assert.match(step2, /bytes read when the write ran, not the preview's bytes/i);
  assert.match(step2, /every write path that saves a snapshot/i);
  assert.match(step2, /previews save nothing/i);
  assert.match(step2, /rejected, failed or unchanged write saves no snapshot/i);
  assert.match(step2, /binary bytes kept exactly/i);
  assert.match(step2, /created files removed/i);
  assert.match(step2, /symlink and secret targets refused/i);
});

test("the reminder beside every message repeats the execution-only snapshot rule", () => {
  assert.match(REMINDER, /that moment alone decides/i);
  assert.match(REMINDER, /never stage or reuse preview bytes/i);
  assert.match(REMINDER, /delete the old path/i);
  assert.match(REMINDER, /changed while the write waited/i);
  assert.match(REMINDER, /bytes read at execution/i);
  assert.match(REMINDER, /a preview saves nothing/i);
  assert.match(REMINDER, /rejected, failed or unchanged writes save nothing/i);
  assert.match(REMINDER, /binary bytes kept exactly/i);
  assert.match(REMINDER, /created files removed/i);
  assert.match(REMINDER, /symlink and secret targets refused/i);
});
