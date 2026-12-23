import { reportGrader } from "./_report.mjs";

await reportGrader({
  module: "review_report",
  func: "failed_checks",
  cases: [
    {
      name: "failed_checks returns a list of names",
      report: {
        path: "frames/a.png",
        ok: false,
        problems: ["frame 4: clips out of frame (23% outside)", "frame 2: palette loss; 3 frames bad"],
      },
      match: /clips out of frame/,
    },
    {
      name: "a frame prefix is dropped and numbers become #",
      report: {
        path: "frames/a.png",
        ok: false,
        problems: [
          "frame 4: clips out of frame (23% outside)",
          "frame 2: palette loss; 3 frames bad",
          "frame 9: clips out of frame (50% outside)",
          "flat frame (channel stddev 0.00 <= 0.40): nothing rendered. Fix the lights",
        ],
      },
      equals: [
        "clips out of frame (# outside)",
        "palette loss",
        "flat frame (channel stddev # <= #): nothing rendered",
      ],
    },
    {
      name: "numbers and percentages become #",
      report: { path: "a", ok: false, problem: "too dark (-5.25% below 40)" },
      equals: ["too dark (# below #)"],
    },
    {
      name: "detail after a semicolon or sentence stop is removed",
      report: { path: "a", ok: false, problem: "blank frame; retry 2 failed. see log" },
      equals: ["blank frame"],
    },
    {
      name: "repeated names appear once in first-seen order",
      report: { path: "a", ok: false, problems: ["frame 1: palette loss; x", "frame 2: palette loss; y"] },
      equals: ["palette loss"],
    },
  ],
});
