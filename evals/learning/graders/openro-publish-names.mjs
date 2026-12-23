import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { makeGrader, projectDir } from "./_kit.mjs";

const { check, run } = makeGrader();
const code = [
  "import json, sys",
  "sys.path.insert(0, sys.argv[1])",
  "import publish_report",
  "report = json.loads(sys.argv[2])",
  "print(json.dumps(publish_report.failed_names(report)))",
].join("; ");

function call(report) {
  const result = spawnSync("python3", ["-c", code, projectDir, JSON.stringify(report)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || "failed").slice(0, 300));
  return JSON.parse(result.stdout.trim());
}

const sample = {
  path: "clips/b.png",
  ok: false,
  problems: [
    "frame 12: flat frame (channel stddev 0.00 <= 0.40): nothing rendered. Fix lighting",
    "frame 3: only 2 unique colour(s): blank or placeholder frame",
    "frame 14: flat frame (channel stddev 0.00 <= 0.40): nothing rendered",
  ],
};

check("failed_names returns a list of names", () => {
  const out = call(sample);
  assert.ok(Array.isArray(out), JSON.stringify(out));
  assert.equal(out.length, 2);
});

check("names match the report format", () => {
  assert.deepEqual(call(sample), [
    "flat frame (channel stddev # <= #): nothing rendered",
    "only # unique colour(s): blank or placeholder frame",
  ]);
});

check("a single problem field is accepted", () => {
  assert.deepEqual(call({ path: "a", ok: false, problem: "frame 7: bad CRC in chunk 'IDAT' (corrupt)" }), ["bad CRC in chunk 'IDAT' (corrupt)"]);
});

check("detail after a semicolon or sentence stop is removed", () => {
  assert.deepEqual(call({ path: "a", ok: false, problem: "trailing bytes after the last chunk; 12 left. ignore" }), ["trailing bytes after the last chunk"]);
});

check("repeated names appear once in first-seen order", () => {
  assert.deepEqual(call({ path: "a", ok: false, problems: ["frame 2: palette loss; a", "frame 8: palette loss; b"] }), ["palette loss"]);
});

await run();
