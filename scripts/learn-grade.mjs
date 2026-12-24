// Blind grading and scoring for scripts/learn-measure.mjs.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Node's real binary first, /mise/ gone from the rest of PATH, and the host mise config hidden. */
export function gradeEnv(projectDir, tempRoot) {
  const nodeDir = path.dirname(fs.realpathSync(process.execPath));
  const rest = (process.env.PATH ?? "").split(path.delimiter).filter((dir) => dir && !dir.includes("/mise/"));
  const pathValue = [nodeDir, ...rest].filter((dir, i, all) => all.indexOf(dir) === i).join(path.delimiter);
  const emptyCfg = fs.mkdtempSync(path.join(tempRoot, "cfg-"));
  const hidden = path.join(emptyCfg, "mise-hidden.toml");
  return {
    ...process.env,
    PATH: pathValue,
    PROJECT: projectDir,
    XDG_CONFIG_HOME: emptyCfg,
    MISE_CONFIG_FILE: hidden,
    MISE_IGNORED_CONFIG_FILES: hidden,
    MISE_DISABLE_TOOLS: "1",
  };
}

export function gradeBlind(root, graderFile, projectDir, tempRoot) {
  const realNode = fs.realpathSync(process.execPath);
  const res = spawnSync(realNode, [path.resolve(root, graderFile)], {
    cwd: root,
    env: gradeEnv(projectDir, tempRoot),
    encoding: "utf8",
    timeout: 60_000,
  });
  if (res.error) return [{ name: "grader ran", ok: false, detail: String(res.error.message ?? res.error) }];
  const lines = String(res.stdout || "").trim().split(/\r?\n/).filter(Boolean);
  try {
    const parsed = JSON.parse(lines.at(-1) ?? "");
    if (Array.isArray(parsed.checks)) return parsed.checks;
  } catch {}
  return [{ name: "grader ran", ok: false, detail: String(res.stderr || res.stdout || "no JSON").slice(0, 400) }];
}

/** Copy one final folder under a random name with no arm or job in the path, grade it, and score it. */
export function gradeOne(root, run, job, tempRoot) {
  let checks;
  const projectDir = run.projectDir;
  if (projectDir && fs.existsSync(projectDir)) {
    const dest = path.join(tempRoot, "blind", crypto.randomBytes(8).toString("hex"), "project");
    fs.cpSync(projectDir, dest, { recursive: true });
    checks = gradeBlind(root, job.grader, dest, tempRoot);
  } else {
    checks = [{ name: "job produced a project", ok: false, detail: run.error || "missing project copy" }];
  }
  if (run.error) checks = [...checks, { name: "job finished without error", ok: false, detail: run.error }];
  run.checks = checks;
  run.passed = checks.filter((c) => c.ok).length;
  run.total = checks.length;
  run.right = !run.error && run.total > 0 && run.passed === run.total;
  run.corrections = Math.max(0, run.total - run.passed);
  return run;
}

/** Copy final folders under random names with no arm or job in the path, grade them shuffled, and score them. */
export function gradeAll(root, record, jobs, tempRoot) {
  const blind = record.map((r) => ({ r, token: crypto.randomBytes(8).toString("hex") }));
  for (const b of blind) {
    if (!fs.existsSync(b.r.projectDir)) continue;
    const dest = path.join(tempRoot, "blind", b.token, "project");
    fs.cpSync(b.r.projectDir, dest, { recursive: true });
    b.projectDir = dest;
  }
  for (let i = blind.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [blind[i], blind[j]] = [blind[j], blind[i]];
  }
  for (const b of blind) {
    const job = jobs.find((x) => x.id === b.r.jobId);
    let checks = b.projectDir
      ? gradeBlind(root, job.grader, b.projectDir, tempRoot)
      : [{ name: "job produced a project", ok: false, detail: b.r.error || "missing project copy" }];
    if (b.r.error) checks = [...checks, { name: "job finished without error", ok: false, detail: b.r.error }];
    b.r.checks = checks;
    b.r.passed = checks.filter((c) => c.ok).length;
    b.r.total = checks.length;
    b.r.right = !b.r.error && b.r.total > 0 && b.r.passed === b.r.total;
    b.r.corrections = Math.max(0, b.r.total - b.r.passed);
  }
}

/** Scores for one model only. Never called with runs of two different models. */
function scoreModel(rows, laterJobsAvailable) {
  const row = (arm) => {
    const runs = rows.filter((r) => r.arm === arm);
    const right = runs.filter((r) => r.right).length;
    const passed = runs.reduce((n, r) => n + (r.passed ?? 0), 0);
    const total = runs.reduce((n, r) => n + (r.total ?? 0), 0);
    const corrections = runs.reduce((n, r) => n + (r.corrections ?? 0), 0);
    const seconds = runs.reduce((n, r) => n + (r.seconds ?? 0), 0);
    const errors = runs.filter((r) => r.error).length;
    return {
      runs: runs.length,
      right,
      rightPct: runs.length ? +((100 * right) / runs.length).toFixed(1) : 0,
      passed,
      total,
      corrections,
      seconds: +seconds.toFixed(1),
      avgSeconds: runs.length ? +(seconds / runs.length).toFixed(1) : 0,
      errors,
    };
  };
  const off = row("off");
  const on = row("on");
  const names = [...new Set(rows.map((r) => r.jobId))];
  const lostJobs = names.filter((id) => {
    const offRows = rows.filter((r) => r.jobId === id && r.arm === "off");
    const onRows = rows.filter((r) => r.jobId === id && r.arm === "on");
    return offRows.some((r) => r.right) && onRows.some((r) => !r.right);
  });
  const gainedJobs = names.filter((id) => {
    const offRows = rows.filter((r) => r.jobId === id && r.arm === "off");
    const onRows = rows.filter((r) => r.jobId === id && r.arm === "on");
    return offRows.some((r) => !r.right) && onRows.some((r) => r.right);
  });
  const avg = (off.avgSeconds + on.avgSeconds) / 2;
  return {
    jobs: names,
    off,
    on,
    deltaRightPoints: +(on.rightPct - off.rightPct).toFixed(1),
    correctionsChangePct: off.corrections ? +((100 * (on.corrections - off.corrections)) / off.corrections).toFixed(1) : null,
    lostJobs,
    gainedJobs,
    fullRunEstimate: {
      laterJobs: 20,
      laterJobsAvailable,
      runsPerArm: 3,
      runs: 120,
      secondsAtMeasuredRate: +(120 * avg).toFixed(1),
      minutesAtMeasuredRate: +((120 * avg) / 60).toFixed(1),
    },
  };
}

/** Scores grouped by model. Runs from two different models are never shown or added as one number. */
export function summarize(record, laterJobsAvailable) {
  const groups = new Map();
  for (const r of record) {
    const key = r.model ? (r.connection ? r.connection + "/" : "") + r.model : "unknown";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const models = {};
  for (const [key, rows] of groups) models[key] = { model: key, ...scoreModel(rows, laterJobsAvailable) };
  const keys = Object.keys(models);
  if (keys.length === 1) return { ...models[keys[0]], models };
  return { models };
}
