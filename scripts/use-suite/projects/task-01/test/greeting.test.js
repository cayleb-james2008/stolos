import test from "node:test";
import assert from "node:assert/strict";
import { greeting } from "../src/greeting.js";

test("greets a person by name", () => {
  assert.equal(greeting("Ada"), "Hello, Ada!");
});
