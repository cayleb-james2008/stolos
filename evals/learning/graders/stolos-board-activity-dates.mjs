import assert from "node:assert/strict";
import { makeGrader, projectURL } from "./_kit.mjs";

const { check, run } = makeGrader();
const activity = await import(projectURL("activity.js"));
const day = (y, m, d) => Date.UTC(y, m - 1, d, 12, 0, 0);

check("activity entry shows 31.12.2026", () => {
  const entry = activity.activityEntry({ text: "paid", at: day(2026, 12, 31) });
  assert.equal(entry.day, "31.12.2026");
});

check("activity entry keeps leading zeroes", () => {
  const entry = activity.activityEntry({ text: "joined", at: day(2027, 3, 5) });
  assert.equal(entry.day, "05.03.2027");
});

check("a leap day keeps its full year", () => {
  const entry = activity.activityEntry({ text: "sent", at: day(2028, 2, 29) });
  assert.equal(entry.day, "29.02.2028");
});

check("activity fields still work", () => {
  const entry = activity.activityEntry({ text: "paid", at: day(2026, 12, 31) });
  assert.equal(entry.text, "paid");
  assert.equal(activity.activityCount([{}, {}]), 2);
});

await run();
