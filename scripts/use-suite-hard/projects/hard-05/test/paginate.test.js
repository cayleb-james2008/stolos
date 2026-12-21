import test from "node:test";
import assert from "node:assert/strict";
import { pageOf } from "../src/paginate.js";

test("returns the first page", () => {
  assert.deepEqual(pageOf(["a", "b", "c", "d", "e"], 0, 2), ["a", "b"]);
});
