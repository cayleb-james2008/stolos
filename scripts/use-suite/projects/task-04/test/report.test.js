import test from "node:test";
import assert from "node:assert/strict";
import { invoiceLine } from "../src/invoice.js";
import { summaryLine } from "../src/summary.js";

test("formats invoice and summary lines", () => {
  assert.equal(invoiceLine("Tea", 350), "Tea: $3.50");
  assert.equal(summaryLine("May", 1234), "Total for May: $12.34");
});
