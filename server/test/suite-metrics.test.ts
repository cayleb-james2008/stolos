import test from "node:test";
import assert from "node:assert/strict";
import { extractMetrics } from "../../scripts/use-suite-hard/metrics.mjs";

const task = { checkPatterns: ["npm test", "npm run typecheck"] };
const taskOne = { checkPatterns: ["npm test"] };

function gate(seq: number, turnId: string, edits: Array<{ path: string; at: number; outcome?: string }>, checks: Array<{ command: string; passed: boolean; exitCode: number; at: number; outputTail?: string }>) {
  return {
    seq,
    type: "gate",
    at: 1000,
    data: {
      turnId,
      result: {
        verdict: "VERIFIED",
        summary: "ok",
        edits: edits.map((e) => ({ ...e, kind: "edit" })),
        checks,
      },
    },
  };
}

test("a failing baseline check before the first product edit is labeled baseline and is not a repair", () => {
  const events = [
    gate(
      1,
      "turn_a",
      [
        { path: "test/paginate.test.js", at: 150 },
        { path: "src/paginate.js", at: 250 },
      ],
      [
        { command: "npm test", passed: false, exitCode: 1, at: 200 },
        { command: "npm test", passed: true, exitCode: 0, at: 300 },
      ],
    ),
  ];
  const m = extractMetrics(taskOne, events, 0);
  assert.equal(m.checkRuns.length, 2);
  assert.equal(m.checkRuns[0].baseline, true, "pre-fix failing run is labeled baseline");
  assert.equal(m.checkRuns[0].passed, false);
  assert.equal(m.checkRuns[1].baseline, false);
  assert.equal(m.checkRuns[1].passed, true);
  assert.equal(m.baselineChecks, 1);
  assert.equal(m.failedChecks, 0);
  assert.equal(m.repairs, 0, "baseline failure is not a repair");
  assert.equal(m.firstTryPass, true);
});

test("a failed post-edit check followed by a passing rerun counts one repair", () => {
  const events = [
    gate(
      1,
      "turn_b",
      [{ path: "src/a.js", at: 150 }],
      [
        { command: "npm test", passed: false, exitCode: 1, at: 200 },
        { command: "npm test", passed: true, exitCode: 0, at: 300 },
      ],
    ),
  ];
  const m = extractMetrics(taskOne, events, 0);
  assert.equal(m.checkRuns[0].baseline, false);
  assert.equal(m.repairs, 1);
  assert.equal(m.failedChecks, 1);
  assert.equal(m.firstTryPass, false);
});

test("a passing combined check reports each part with its own name and result", () => {
  const events = [
    gate(1, "turn_c", [{ path: "src/a.js", at: 100 }], [
      { command: "npm test && npm run typecheck", passed: true, exitCode: 0, at: 200 },
    ]),
  ];
  const m = extractMetrics(task, events, 0);
  assert.deepEqual(
    m.checkRuns.map((r) => ({ name: r.name, passed: r.passed })),
    [
      { name: "npm test", passed: true },
      { name: "npm run typecheck", passed: true },
    ],
  );
  assert.equal(m.checkRuns.some((r) => r.chainFailed), false);
  assert.equal(m.repairs, 0);
  assert.equal(m.firstTryPass, true);
});

test("a failed combined check says the chain failed, names its parts, and credits no part as passed", () => {
  const events = [
    gate(1, "turn_d", [{ path: "src/a.js", at: 100 }], [
      { command: "npm test && npm run typecheck", passed: false, exitCode: 1, at: 200 },
    ]),
  ];
  const m = extractMetrics(task, events, 0);
  assert.equal(m.checkRuns.length, 1);
  const run = m.checkRuns[0];
  assert.equal(run.passed, false);
  assert.equal(run.chainFailed, true);
  assert.deepEqual(run.parts, ["npm test", "npm run typecheck"]);
  assert.match(run.name, /chain failed/);
  assert.match(run.name, /npm test/);
  assert.match(run.name, /npm run typecheck/);
  assert.equal(m.checkRuns.some((r) => r.passed), false, "no per-part passed results");
  assert.equal(m.firstTryPass, false);
});

test("an unsplittable chain never credits per-part passes even when the shell exits 0", () => {
  const events = [
    gate(1, "turn_e", [{ path: "src/a.js", at: 100 }], [
      { command: "npm test ; npm run typecheck", passed: true, exitCode: 0, at: 200 },
    ]),
  ];
  const m = extractMetrics(task, events, 0);
  assert.equal(m.checkRuns.length, 1);
  assert.equal(m.checkRuns[0].chainFailed, true);
  assert.equal(m.checkRuns[0].passed, false);
  assert.deepEqual(m.checkRuns[0].parts, ["npm test", "npm run typecheck"]);
  assert.equal(m.checkRuns.some((r) => r.passed), false);
  assert.equal(m.firstTryPass, false);
});

test("a failed combined check names the failing part when the output tail identifies it", () => {
  const events = [
    gate(1, "turn_d2", [{ path: "src/a.js", at: 100 }], [
      {
        command: "npm test && npm run typecheck",
        passed: false,
        exitCode: 1,
        at: 200,
        outputTail: "✖ typecheck failed",
      },
    ]),
  ];
  const m = extractMetrics(task, events, 0);
  assert.equal(m.checkRuns.length, 1);
  assert.equal(m.checkRuns[0].chainFailed, true);
  assert.equal(m.checkRuns[0].failedPart, "npm run typecheck");
  assert.match(m.checkRuns[0].name, /npm run typecheck failed/);
  assert.equal(m.checkRuns.some((r) => r.passed), false);
});

test("a command that only mentions a check name does not count as that check", () => {
  const events = [
    gate(1, "turn_echo", [{ path: "src/a.js", at: 100 }], [
      { command: "echo npm test", passed: true, exitCode: 0, at: 200 },
    ]),
  ];
  const m = extractMetrics(taskOne, events, 0);
  assert.equal(m.checkRuns.length, 1);
  assert.equal(m.checkRuns[0].name, "echo npm test");
  assert.equal(m.allRequiredChecksRan, false);
  assert.equal(m.finalCheckPassed, false);
  assert.equal(m.firstTryPass, false);
});

test("a heredoc script with a trailing check chain reports the check parts, not script text", () => {
  const command = "python3 - <<'PY'\nprint('npm test && npm run typecheck')\nPY\nnpm test && npm run typecheck";
  const events = [
    gate(1, "turn_heredoc", [{ path: "src/a.js", at: 100 }], [
      { command, passed: true, exitCode: 0, at: 200 },
    ]),
  ];
  const m = extractMetrics(task, events, 0);
  const names = m.checkRuns.map((r) => r.name);
  assert.ok(names.includes("npm test"), "reports npm test part");
  assert.ok(names.includes("npm run typecheck"), "reports typecheck part");
  assert.ok(names.includes("python3 - <<'PY' (script)"), "names the script part without its body");
  assert.equal(m.firstTryPass, true);
  assert.equal(m.checkRuns.every((r) => r.passed), true);
});

test("a heredoc command with no trailing check does not credit check names inside script text", () => {
  const command = "python3 - <<'PY'\nprint('npm test')\nPY";
  const events = [
    gate(1, "turn_heredoc_only", [{ path: "src/a.js", at: 100 }], [
      { command, passed: true, exitCode: 0, at: 200 },
    ]),
  ];
  const m = extractMetrics(taskOne, events, 0);
  assert.equal(m.allRequiredChecksRan, false);
  assert.equal(m.finalCheckPassed, false);
  assert.equal(m.firstTryPass, false);
});

test("a failed combined check rerun as one passing chain counts one repair", () => {
  const events = [
    gate(
      1,
      "turn_f",
      [{ path: "src/a.js", at: 100 }],
      [
        { command: "npm test && npm run typecheck", passed: false, exitCode: 1, at: 200 },
        { command: "npm test && npm run typecheck", passed: true, exitCode: 0, at: 300 },
      ],
    ),
  ];
  const m = extractMetrics(task, events, 0);
  assert.equal(m.repairs, 1);
  assert.equal(m.failedChecks, 1);
  assert.equal(m.firstTryPass, false);
  assert.equal(m.checkRuns.filter((r) => r.passed).length, 2);
});
