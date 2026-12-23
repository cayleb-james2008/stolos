import assert from "node:assert/strict";
import { makeGrader, projectURL } from "./_kit.mjs";

const { check, run } = makeGrader();
const dates = await import(projectURL("dates.js"));
const members = await import(projectURL("members.js"));
const day = (y, m, d) => Date.UTC(y, m - 1, d, 12, 0, 0);

check("member row shows 31.12.2026", () => {
  const row = members.memberRow({ name: "Ada", joined: day(2026, 12, 31), plan: "pro" });
  assert.equal(row.joined, "31.12.2026");
});

check("formatShortDate keeps leading zeroes", () => {
  assert.equal(dates.formatShortDate(day(2027, 3, 5)), "05.03.2027");
});

check("a leap day keeps its full year", () => {
  assert.equal(dates.formatShortDate(day(2028, 2, 29)), "29.02.2028");
});

check("member count still works", () => {
  assert.equal(members.memberCount([{ plan: "pro" }, { plan: "guest" }]), 1);
});

await run();
