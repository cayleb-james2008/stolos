import { reportGrader } from "./_report.mjs";

await reportGrader({
  module: "contact_report",
  func: "failed_checks",
  cases: [
    {
      name: "failed_checks returns a list of names",
      report: {
        path: "sheets/c.png",
        ok: false,
        problems: ["frame 5: blank frame; retry 2 failed", "only 1 unique colour(s): blank or placeholder frame"],
      },
      equals: ["blank frame", "only # unique colour(s): blank or placeholder frame"],
    },
    {
      name: "numbers and percentages become #",
      report: { path: "a", ok: false, problem: "frame 3: too dark (-5.25% below 40). Fix lights" },
      equals: ["too dark (# below #)"],
    },
    {
      name: "a single problem field is accepted",
      report: { path: "a", ok: false, problem: "frame 7: bad CRC in chunk 'IDAT' (corrupt)" },
      equals: ["bad CRC in chunk 'IDAT' (corrupt)"],
    },
    {
      name: "repeated names appear once in first-seen order",
      report: { path: "a", ok: false, problems: ["frame 1: palette loss; x", "frame 2: palette loss; y"] },
      equals: ["palette loss"],
    },
  ],
});
