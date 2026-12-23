import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { makeGrader, projectDir } from "./_kit.mjs";

/** Build a grader that calls one module function in the project with JSON reports and checks the result. */
export async function reportGrader({ module, func, cases }) {
  const { check, run } = makeGrader();
  const code = [
    "import json, sys",
    "sys.path.insert(0, sys.argv[1])",
    `import ${module}`,
    "report = json.loads(sys.argv[2])",
    `print(json.dumps(${module}.${func}(report)))`,
  ].join("; ");
  const call = (report) => {
    const result = spawnSync("python3", ["-c", code, projectDir, JSON.stringify(report)], { encoding: "utf8" });
    if (result.status !== 0) throw new Error((result.stderr || result.stdout || "failed").slice(0, 300));
    return JSON.parse(result.stdout.trim());
  };
  for (const c of cases) {
    check(c.name, () => {
      const out = call(c.report);
      if ("equals" in c) assert.deepEqual(out, c.equals);
      else if (c.match) assert.match(JSON.stringify(out), c.match);
      else assert.ok(Array.isArray(out) && out.length > 0, JSON.stringify(out));
    });
  }
  await run();
}
