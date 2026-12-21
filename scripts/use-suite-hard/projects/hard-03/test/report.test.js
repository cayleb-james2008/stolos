import test from "node:test";
import assert from "node:assert/strict";
import { orderLine } from "../src/orders.js";
import { invoiceLine } from "../src/invoices.js";
import { receiptLine } from "../src/receipts.js";
import { reminderLine } from "../src/reminders.js";

test("formats an order line", () => {
  assert.equal(orderLine({ id: "A1", placedAt: "2026-03-04T12:00:00Z" }), "A1 on 2026-03-04");
});

test("formats an invoice line", () => {
  assert.equal(invoiceLine({ number: "INV-9", issuedAt: "2026-04-15T08:30:00Z" }), "INV-9 issued 2026-04-15");
});

test("formats a receipt line", () => {
  assert.equal(receiptLine({ code: "R7", paidAt: "2026-05-20T23:59:00Z" }), "R7 paid 2026-05-20");
});

test("formats a reminder line", () => {
  assert.equal(reminderLine({ name: "Water plants", dueAt: "2026-06-01T00:00:00Z" }), "Water plants due 2026-06-01");
});
