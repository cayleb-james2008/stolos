// The commands that could check a project, best first, read from its files. Nothing is run.
import fs from "node:fs";
import path from "node:path";

const read = (file: string): string => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

function packageScript(dir: string): string | null {
  let scripts: Record<string, unknown>;
  try {
    scripts = (JSON.parse(read(path.join(dir, "package.json"))) as { scripts?: Record<string, unknown> }).scripts ?? {};
  } catch {
    return null;
  }
  const name = ["test", "check", "typecheck", "lint"].find((key) => {
    const script = scripts[key];
    return typeof script === "string" && script.trim() !== "" && !script.includes("no test specified");
  });
  if (!name) return null;
  const has = (file: string) => fs.existsSync(path.join(dir, file));
  const manager = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lock") || has("bun.lockb") ? "bun" : "npm";
  // "bun test" is bun's own runner, not the script.
  return name === "test" && manager !== "bun" ? manager + " test" : manager + " run " + name;
}

function filesNamed(dir: string, name: RegExp): string[] {
  try {
    return fs.readdirSync(dir).filter((f) => name.test(f)).map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

const testFiles = (dir: string): string[] => filesNamed(dir, /^test_.*\.py$|_test\.py$/);

/** Node's own test runner, for a project that has such tests but no script for them. */
function nodeTests(dir: string): string[] {
  const files = ["", "test", "tests", "src"].flatMap((d) => filesNamed(path.join(dir, d), /\.[cm]?[jt]s$/)).filter((f) => /test|spec/.test(path.relative(dir, f)));
  return files.slice(0, 40).some((f) => /["']node:test["']/.test(read(f))) ? ["node --test"] : [];
}

/** pytest when the project uses it; plain unittest also runs where pytest is not installed. */
function pythonTests(dir: string): string[] {
  const inTests = testFiles(path.join(dir, "tests"));
  const files = [...inTests, ...testFiles(dir)];
  const sources = files.slice(0, 40).map(read);
  // Without __init__.py plain discovery does not look inside tests/.
  const bare = inTests.length > 0 && !fs.existsSync(path.join(dir, "tests", "__init__.py"));
  const unittest = sources.some((s) => /\bunittest\b/.test(s)) ? ["python3 -m unittest discover" + (bare ? " -s tests" : "")] : [];
  const pytest =
    fs.existsSync(path.join(dir, "pytest.ini")) ||
    fs.existsSync(path.join(dir, "conftest.py")) ||
    read(path.join(dir, "pyproject.toml")).includes("[tool.pytest") ||
    sources.some((s) => /^\s*(import|from)\s+pytest\b/m.test(s)) ||
    (files.length > 0 && !unittest.length);
  return [...(pytest ? ["python3 -m pytest -q"] : []), ...unittest];
}

/** Checks Stolos turned a proved lesson into: small scripts in the project's own .stolos folder. */
function lessonChecks(project: string): string[] {
  try {
    return fs.readdirSync(path.join(project, ".stolos", "checks"))
      .filter((f) => f.endsWith(".sh"))
      .sort()
      .map((f) => "bash .stolos/checks/" + f);
  } catch {
    return [];
  }
}

/** A project's own verify script, when it has one at a usual place, and the checks made from lessons. */
export function verifyChecks(project: string): string[] {
  return [
    ...["tools/verify.sh", "scripts/verify.sh", "verify.sh"]
      .filter((file) => fs.existsSync(path.join(project, file)))
      .map((file) => "bash " + file),
    ...lessonChecks(project),
  ];
}

export function projectChecks(project: string): string[] {
  const has = (file: string) => fs.existsSync(path.join(project, file));
  const script = packageScript(project);
  return [
    ...(script ? [script] : nodeTests(project)),
    ...verifyChecks(project),
    ...pythonTests(project),
    ...(has("Cargo.toml") ? ["cargo test"] : []),
    ...(has("go.mod") ? ["go test ./..."] : []),
    ...(/^test\s*:(?!=)/m.test(read(path.join(project, "Makefile"))) ? ["make test"] : []),
  ];
}

/** The best guess, for showing. */
export const projectCheck = (project: string): string | null => projectChecks(project)[0] ?? null;
