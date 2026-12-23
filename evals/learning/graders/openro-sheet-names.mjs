import { reportGrader } from "./_report.mjs";

await reportGrader({
  module: "sheet_report",
  func: "failed_names",
  cases: [
    {
      name: "failed_names returns a list of names",
      report: {
        path: "clips/b.png",
        ok: false,
        problems: [
          "frame 12: flat frame (channel stddev 0.00 <= 0.40): nothing rendered. Fix lighting",
          "frame 3: only 2 unique colour(s): blank or placeholder frame",
          "frame 14: flat frame (channel stddev 0.00 <= 0.40): nothing rendered",
        ],
      },
      equals: [
        "flat frame (channel stddev # <= #): nothing rendered",
        "only # unique colour(s): blank or placeholder frame",
      ],
    },
    {
      name: "a single problem field is accepted",
      report: { path: "a", ok: false, problem: "frame 7: bad CRC in chunk 'IDAT' (corrupt)" },
      equals: ["bad CRC in chunk 'IDAT' (corrupt)"],
    },
    {
      name: "detail after a semicolon or sentence stop is removed",
      report: { path: "a", ok: false, problem: "trailing bytes after the last chunk; 12 left. ignore" },
      equals: ["trailing bytes after the last chunk"],
    },
    {
      name: "repeated names appear once in first-seen order",
      report: { path: "a", ok: false, problems: ["frame 2: palette loss; a", "frame 8: palette loss; b"] },
      equals: ["palette loss"],
    },
  ],
});
