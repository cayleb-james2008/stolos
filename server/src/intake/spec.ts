// Synthesizes a compact 4-line Task Spec (Goal, Quality Bar, Runnable Checks, Verification Plan)
// for Pro-Output tasks without blocking the user unless a Hard Line or genuine product fork exists.
import fs from "node:fs";
import path from "node:path";
import type { IntakeSpec } from "../types.ts";
import type { IntakeClassification } from "./classifier.ts";

/** Detect concrete runnable check commands from the project's root files. */
export function detectProjectChecks(projectDir: string): string[] {
  if (!projectDir || !fs.existsSync(projectDir)) return [];
  const checks: string[] = [];
  const pkgFile = path.join(projectDir, "package.json");
  if (fs.existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8")) as { scripts?: Record<string, string> };
      const scripts = pkg.scripts ?? {};
      if (scripts.typecheck) checks.push("npm run typecheck");
      if (scripts.test) checks.push("npm test");
      if (scripts.build && checks.length < 3) checks.push("npm run build");
    } catch {
      // unreadable package.json
    }
  }
  if (!checks.length && (fs.existsSync(path.join(projectDir, "pyproject.toml")) || fs.existsSync(path.join(projectDir, "pytest.ini")))) {
    checks.push("pytest -q");
  }
  if (!checks.length && fs.existsSync(path.join(projectDir, "Cargo.toml"))) {
    checks.push("cargo test");
  }
  if (!checks.length && fs.existsSync(path.join(projectDir, "go.mod"))) {
    checks.push("go test ./...");
  }
  if (!checks.length && fs.existsSync(path.join(projectDir, "default.project.json"))) {
    checks.push("rojo build --output /dev/null");
  }
  return checks.slice(0, 3);
}

function summarizeGoal(prompt: string): string {
  const clean = prompt
    .replace(/^(?:\/[\w-]+\s+)+/, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > 160 ? clean.slice(0, 157).trimEnd() + "..." : clean;
}

/** Build a concise IntakeSpec aligned with the project's real checks and task danger level. */
export function synthesizeSpec(
  prompt: string,
  projectDir: string,
  classification: IntakeClassification,
): IntakeSpec {
  const checks = detectProjectChecks(projectDir);
  const qualityBar =
    classification.danger === "one-way"
      ? "Production-safe 1-way change: preserve invariants, validate boundaries, zero regressions, rollback-ready."
      : "Polished, idiomatic implementation reusing existing modules; zero stubs, zero weakened tests.";
  const verification =
    checks.length > 0
      ? `Run ${checks.join(" && ")} via mcp_stolos_check, inspect diff against every requirement, and verify real behavior.`
      : "Write or run a deterministic check proving the requested behavior works before claiming done.";
  const ossBaseline = classification.needsOssScout
    ? "Search vetted MIT/Apache-2.0 OSS baselines and MCP registries via tools_run(tool='oss_scout') before building net-new infrastructure."
    : undefined;

  return {
    goal: summarizeGoal(prompt),
    qualityBar,
    checks,
    verification,
    ...(ossBaseline ? { ossBaseline } : {}),
  };
}

/** Render a compact 4-line prompt block (strictly bounded so Turn-1 token budget stays lean). */
export function formatIntakeSpec(spec: IntakeSpec): string {
  const lines = [
    "[Stolos Task Spec]",
    `Goal: ${spec.goal}`,
    `Quality Bar: ${spec.qualityBar}`,
    `Checks: ${spec.checks.length ? spec.checks.join(" | ") : "define & run a failing-then-passing check"}`,
    `Verify: ${spec.verification}`,
  ];
  if (spec.ossBaseline) lines.push(`OSS Baseline: ${spec.ossBaseline}`);
  return lines.join("\n");
}
