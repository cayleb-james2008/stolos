import assert from "node:assert/strict";
import { makeGrader, projectURL } from "./_kit.mjs";

const { check, run } = makeGrader();
const dates = await import(projectURL("dates.js"));
const orders = await import(projectURL("orders.js"));
const day = (y, m, d) => Date.UTC(y, m - 1, d, 12, 0, 0);

check("order row shows 31.12.2026", () => {
  const row = orders.orderRow({ id: "o1", customer: "Ada", placed: day(2026, 12, 31), total: 42 });
  assert.equal(row.placed, "31.12.2026");
});

check("formatDate keeps leading zeroes", () => {
  assert.equal(dates.formatDate(day(2027, 3, 5)), "05.03.2027");
});

check("order fields still work", () => {
  const row = orders.orderRow({ id: "o1", customer: "Ada", placed: day(2026, 12, 31), total: 42 });
  assert.equal(row.customer, "Ada");
  assert.equal(row.total, 42);
  assert.equal(orders.orderCount([{}, {}]), 2);
});

await run();
