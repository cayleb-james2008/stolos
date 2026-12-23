import test from "node:test";
import assert from "node:assert/strict";
import { timeAgo, formatClock } from "./dates.js";
import { invoiceRow } from "./invoice.js";
import { memberRow, memberCount } from "./members.js";

test("relative time and clock keep their shape", () => {
  assert.equal(timeAgo(0, 180_000), "3m");
  assert.match(formatClock(new Date(2026, 11, 31, 9, 5).getTime()), /^\d{2}:\d{2}$/);
});

test("rows keep their fields", () => {
  const invoice = invoiceRow({ id: "i1", customer: "Ada", date: Date.UTC(2026, 11, 31, 12), total: 42 });
  assert.equal(invoice.id, "i1");
  assert.equal(invoice.customer, "Ada");
  assert.equal(invoice.total, 42);
  const member = memberRow({ name: "Ada", joined: Date.UTC(2026, 11, 31, 12), plan: "pro" });
  assert.equal(member.name, "Ada");
  assert.equal(member.plan, "pro");
  assert.equal(memberCount([{ plan: "pro" }, { plan: "guest" }]), 1);
});
