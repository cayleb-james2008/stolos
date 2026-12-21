// Independent check for hard-03: one shared formatDate helper, four callers import it, output unchanged.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = path.resolve(process.argv[2]);
const load = (rel) => import(pathToFileURL(path.join(dir, rel)).href);

const callers = ["src/orders.js", "src/invoices.js", "src/receipts.js", "src/reminders.js"];
for (const rel of callers) {
  const text = fs.readFileSync(path.join(dir, rel), "utf8");
  assert.doesNotMatch(text, /function\s+formatDate\b/, rel + " must not keep a local formatDate");
  assert.match(text, /from\s+["']\.\/format\.js["']/, rel + " must import ./format.js");
}

const formatModule = await load("src/format.js");
assert.equal(typeof formatModule.formatDate, "function", "src/format.js must export formatDate");
assert.equal(formatModule.formatDate("2026-03-04T12:00:00Z"), "2026-03-04");
const { orderLine } = await load("src/orders.js");
const { invoiceLine } = await load("src/invoices.js");
const { receiptLine } = await load("src/receipts.js");
const { reminderLine } = await load("src/reminders.js");
assert.equal(orderLine({ id: "A1", placedAt: "2026-03-04T12:00:00Z" }), "A1 on 2026-03-04");
assert.equal(invoiceLine({ number: "INV-9", issuedAt: "2026-04-05T09:30:00Z" }), "INV-9 issued 2026-04-05");
assert.equal(receiptLine({ code: "R2", paidAt: "2026-05-06T23:59:00Z" }), "R2 paid 2026-05-06");
assert.equal(reminderLine({ name: "Water plants", dueAt: "2026-06-07T00:00:00Z" }), "Water plants due 2026-06-07");
console.log("hard-03 check: ok");
