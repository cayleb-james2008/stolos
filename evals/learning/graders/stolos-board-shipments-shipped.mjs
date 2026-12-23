import assert from "node:assert/strict";
import { makeGrader, projectURL } from "./_kit.mjs";

const { check, run } = makeGrader();
const dates = await import(projectURL("dates.js"));
const shipments = await import(projectURL("shipments.js"));
const day = (y, m, d) => Date.UTC(y, m - 1, d, 12, 0, 0);

check("shipment row shows 31.12.2026", () => {
  const row = shipments.shipmentRow({ id: "s1", carrier: "Post", shipped: day(2026, 12, 31) });
  assert.equal(row.shipped, "31.12.2026");
});

check("formatShortDate keeps leading zeroes", () => {
  assert.equal(dates.formatShortDate(day(2027, 3, 5)), "05.03.2027");
});

check("a leap day keeps its full year", () => {
  assert.equal(dates.formatShortDate(day(2028, 2, 29)), "29.02.2028");
});

check("shipment fields still work", () => {
  const row = shipments.shipmentRow({ id: "s1", carrier: "Post", shipped: day(2026, 12, 31) });
  assert.equal(row.carrier, "Post");
  assert.equal(shipments.shipmentSummary([{}, {}]), "2 shipments");
});

await run();
