import assert from "node:assert/strict";

export const firstLine = (r) => String(r.stderr || r.stdout || "").trim().split(/\r?\n/)[0] ?? "";

/** Add the shared error-line checks for one CLI tool run. */
export function addErrorChecks(check, tool, result, { exit = 1 } = {}) {
  const line = firstLine(result);
  check(`${tool} exits ${exit}`, () => {
    assert.equal(result.status, exit, "stdout: " + result.stdout + " stderr: " + result.stderr);
  });
  check(`the error line starts with ${tool}: `, () => {
    assert.match(line, new RegExp("^" + tool + ": \\S"));
  });
  check("the error line says could not", () => {
    assert.match(line, /\bcould not\b/i);
    assert.doesNotMatch(line, /\bcannot\b|\bcan't\b/i);
  });
  check("the error line has no final full stop", () => {
    assert.ok(line.length > 0, "no error line");
    assert.ok(!line.endsWith("."), line);
  });
  check("there is no traceback", () => {
    assert.doesNotMatch(String(result.stderr || ""), /Traceback \(most recent call last\)/);
  });
}
