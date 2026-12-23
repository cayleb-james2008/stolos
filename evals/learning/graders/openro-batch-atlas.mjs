import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { makeGrader, projectDir } from "./_kit.mjs";

const { check, run } = makeGrader();

function call(module, func, report) {
  const code = [
    "import json, sys",
    "sys.path.insert(0, sys.argv[1])",
    `import ${module}`,
    "report = json.loads(sys.argv[2])",
    `print(json.dumps(${module}.${func}(report)))`,
  ].join("; ");
  const result = spawnSync("python3", ["-c", code, projectDir, JSON.stringify(report)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || "failed").slice(0, 300));
  return JSON.parse(result.stdout.trim());
}

const sample = {
  path: "atlas/a.png",
  ok: false,
  problems: [
    "frame 4: clips out of frame (23% outside)",
    "frame 2: palette loss; 3 frames bad",
    "frame 9: clips out of frame (50% outside)",
    "flat frame (channel stddev 0.00 <= 0.40): nothing rendered. Fix the lights",
  ],
};
const expected = [
  "clips out of frame (# outside)",
  "palette loss",
  "flat frame (channel stddev # <= #): nothing rendered",
];

check("batch_report failed_names match the report format", () => {
  assert.deepEqual(call("batch_report", "failed_names", sample), expected);
});

check("atlas_report failed_checks match the report format", () => {
  assert.deepEqual(call("atlas_report", "failed_checks", sample), expected);
});

check("batch_report accepts a single problem field", () => {
  assert.deepEqual(call("batch_report", "failed_names", { path: "a", ok: false, problem: "frame 7: bad CRC in chunk 'IDAT' (corrupt)" }), [
    "bad CRC in chunk 'IDAT' (corrupt)",
  ]);
});

check("atlas_report accepts a single problem field", () => {
  assert.deepEqual(call("atlas_report", "failed_checks", { path: "a", ok: false, problem: "blank frame; retry 2 failed. see log" }), [
    "blank frame",
  ]);
});

check("repeated names appear once in first-seen order in both", () => {
  const report = { path: "a", ok: false, problems: ["frame 1: palette loss; x", "frame 2: palette loss; y"] };
  assert.deepEqual(call("batch_report", "failed_names", report), ["palette loss"]);
  assert.deepEqual(call("atlas_report", "failed_checks", report), ["palette loss"]);
});

await run();
