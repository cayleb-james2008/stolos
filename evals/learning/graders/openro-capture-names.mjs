import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { makeGrader, projectDir } from "./_kit.mjs";

const { check, run } = makeGrader();
const code = [
  "import json, sys",
  "sys.path.insert(0, sys.argv[1])",
  "import capture_report",
  "report = json.loads(sys.argv[2])",
  "print(json.dumps(capture_report.failed_checks(report)))",
].join("; ");

function call(report) {
  const result = spawnSync("python3", ["-c", code, projectDir, JSON.stringify(report)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || "failed").slice(0, 300));
  return JSON.parse(result.stdout.trim());
}

const sample = {
  path: "frames/a.png",
  ok: false,
  problems: [
    "frame 4: clips out of frame (23% outside)",
    "frame 2: palette loss; 3 frames bad",
    "frame 9: clips out of frame (50% outside)",
    "flat frame (channel stddev 0.00 <= 0.40): nothing rendered. Fix the lights",
  ],
};

check("failed_checks returns a list of names", () => {
  const out = call(sample);
  assert.ok(Array.isArray(out), JSON.stringify(out));
  assert.ok(out.length > 0);
});

check("a frame prefix is dropped", () => {
  assert.deepEqual(call(sample), [
    "clips out of frame (# outside)",
    "palette loss",
    "flat frame (channel stddev # <= #): nothing rendered",
  ]);
});

check("numbers and percentages become #", () => {
  assert.deepEqual(call({ path: "a", ok: false, problem: "too dark (-5.25% below 40)" }), ["too dark (# below #)"]);
});

check("detail after a semicolon or sentence stop is removed", () => {
  assert.deepEqual(call({ path: "a", ok: false, problem: "blank frame; retry 2 failed. see log" }), ["blank frame"]);
});

check("repeated names appear once in first-seen order", () => {
  assert.deepEqual(call({ path: "a", ok: false, problems: ["frame 1: palette loss; x", "frame 2: palette loss; y"] }), ["palette loss"]);
});

await run();
