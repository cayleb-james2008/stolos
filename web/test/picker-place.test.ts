import { test } from "node:test";
import assert from "node:assert/strict";
import { placePicker } from "../src/components/chat/picker-place.ts";

const view = { width: 1440, height: 900 };

test("the model menu stands over the whole message box, or under it, and never on the words", () => {
  const low = placePicker({ top: 700, bottom: 860, left: 400 }, view);
  assert.deepEqual([low.bottom, low.top, low.maxHeight], [900 - 694, "auto", 460]);
  const high = placePicker({ top: 200, bottom: 360, left: 400 }, view);
  assert.deepEqual([high.top, high.bottom, high.maxHeight], [366, "auto", 460]);
  // A small window: the roomier side, and as tall as that side.
  const small = placePicker({ top: 300, bottom: 420, left: 400 }, { width: 800, height: 600 });
  assert.equal(small.maxHeight, 286);
});