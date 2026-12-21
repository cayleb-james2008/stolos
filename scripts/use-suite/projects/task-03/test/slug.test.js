import test from "node:test";
import assert from "node:assert/strict";
import { slugify } from "../src/slug.js";

test("slugifies a simple title", () => {
  assert.equal(slugify("Hello World"), "hello-world");
});

test("collapses punctuation and extra spaces", () => {
  assert.equal(slugify("  Hello,   World!  "), "hello-world");
  assert.equal(slugify("Make It   Snug"), "make-it-snug");
});
