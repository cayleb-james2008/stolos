import test from "node:test";
import assert from "node:assert/strict";
import { add, subtract } from "../src/math.js";

test("adds and subtracts numbers", () => {
  assert.equal(add(2, 3), 5);
  assert.equal(subtract(5, 3), 2);
});
