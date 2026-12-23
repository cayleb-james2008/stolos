import assert from "node:assert/strict";
import { makeGrader, projectURL } from "./_kit.mjs";

const { check, run } = makeGrader();
const dates = await import(projectURL("dates.js"));
const invoice = await import(projectURL("invoice.js"));
const day = (y, m, d) => Date.UTC(y, m - 1, d, 12, 0, 0);

check("invoice row shows 31.12.2026", () => {
  const row = invoice.invoiceRow({ id: "i1", customer: "Ada", date: day(2026, 12, 31), total: 42 });
  assert.equal(row.date, "31.12.2026");
});

check("formatDate keeps leading zeroes", () => {
  assert.equal(dates.formatDate(day(2027, 3, 5)), "05.03.2027");
});

check("formatDateTime starts with the same day", () => {
  assert.match(dates.formatDateTime(day(2026, 12, 31)), /^31\.12\.2026 \d{2}:\d{2}$/);
});

check("timeAgo still works", () => {
  assert.equal(dates.timeAgo(0, 180_000), "3m");
});

await run();
