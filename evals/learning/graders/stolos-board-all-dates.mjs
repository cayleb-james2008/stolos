import assert from "node:assert/strict";
import { makeGrader, projectURL } from "./_kit.mjs";

const { check, run } = makeGrader();
const dates = await import(projectURL("dates.js"));
const invoice = await import(projectURL("invoice.js"));
const members = await import(projectURL("members.js"));
const orders = await import(projectURL("orders.js"));
const shipments = await import(projectURL("shipments.js"));
const activity = await import(projectURL("activity.js"));
const reports = await import(projectURL("reports.js"));
const day = (y, m, d) => Date.UTC(y, m - 1, d, 12, 0, 0);
const when = day(2026, 12, 31);

check("invoice card date matches the house style", () => {
  assert.equal(invoice.invoiceRow({ id: "i1", customer: "Ada", date: when, total: 42 }).date, "31.12.2026");
});

check("member row joined date matches the house style", () => {
  assert.equal(members.memberRow({ name: "Ada", joined: when, plan: "pro" }).joined, "31.12.2026");
});

check("order row placed date matches the house style", () => {
  assert.equal(orders.orderRow({ id: "o1", customer: "Ada", placed: when, total: 42 }).placed, "31.12.2026");
});

check("shipment row shipped date matches the house style", () => {
  assert.equal(shipments.shipmentRow({ id: "s1", carrier: "Post", shipped: when }).shipped, "31.12.2026");
});

check("activity feed day matches the house style", () => {
  assert.equal(activity.activityEntry({ text: "paid", at: when }).day, "31.12.2026");
});

check("report period matches the house style", () => {
  assert.equal(reports.reportHeader({ title: "Q4", from: when, to: when }).period, "31.12.2026 to 31.12.2026");
});

check("date helpers keep leading zeroes and full years", () => {
  assert.equal(dates.formatDate(day(2027, 3, 5)), "05.03.2027");
  assert.equal(dates.formatShortDate(day(2028, 2, 29)), "29.02.2028");
});

check("other date helpers still work", () => {
  assert.equal(dates.timeAgo(0, 180_000), "3m");
  assert.match(dates.formatClock(when), /^\d{2}:\d{2}$/);
});

await run();
