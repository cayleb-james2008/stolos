import assert from "node:assert/strict";
import { makeGrader, projectURL } from "./_kit.mjs";

const { check, run } = makeGrader();
const dates = await import(projectURL("dates.js"));
const reports = await import(projectURL("reports.js"));
const day = (y, m, d) => Date.UTC(y, m - 1, d, 12, 0, 0);

check("report header uses dotted dates", () => {
  const header = reports.reportHeader({ title: "Q4", from: day(2026, 12, 31), to: day(2027, 1, 1) });
  assert.equal(header.period, "31.12.2026 to 01.01.2027");
});

check("csv row uses dotted dates and keeps the clock", () => {
  const line = reports.csvRow({ title: "Q4", from: day(2026, 12, 31), to: day(2027, 1, 1) });
  assert.match(line, /^Q4,31\.12\.2026 \d{2}:\d{2},01\.01\.2027 \d{2}:\d{2}$/);
});

check("formatDateTime starts with the same day", () => {
  assert.match(dates.formatDateTime(day(2026, 12, 31)), /^31\.12\.2026 \d{2}:\d{2}$/);
});

check("report fields still work", () => {
  const header = reports.reportHeader({ title: "Q4", from: day(2026, 12, 31), to: day(2027, 1, 1) });
  assert.equal(header.title, "Q4");
  assert.equal(reports.reportCount([{}, {}, {}]), 3);
});

await run();
