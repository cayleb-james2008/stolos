// Independent work-done checks for the hard use suite: files, unchanged/changed baselines,
// a shell check command and per-task checker scripts kept outside the seeded project.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

export function snapshotTree(dir, rel = "") {
  const out = new Map();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const childRel = rel ? rel + "/" + entry.name : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [k, v] of snapshotTree(abs, childRel)) out.set(k, v);
    } else if (entry.isFile()) {
      out.set(childRel, fs.readFileSync(abs).toString("base64"));
    }
  }
  return out;
}

function tail(text, max = 300) {
  return String(text || "").trim().split(/\r?\n/).slice(-3).join(" | ").slice(0, max);
}

export function evaluateVerify(spec, { projectDir, taskRoot, finalReply, beforeSnapshot, suiteDir, env }) {
  const failures = [];
  if (spec.unchangedProject && beforeSnapshot) {
    const after = snapshotTree(projectDir);
    for (const [rel, content] of beforeSnapshot) {
      if (!after.has(rel)) failures.push("file was removed: " + rel);
      else if (after.get(rel) !== content) failures.push("file changed: " + rel);
    }
    for (const rel of after.keys()) {
      if (!beforeSnapshot.has(rel)) failures.push("file was created: " + rel);
    }
  }
  for (const rel of spec.unchangedFiles || []) {
    const abs = path.join(projectDir, rel);
    if (!beforeSnapshot || !beforeSnapshot.has(rel)) failures.push("baseline missing for unchanged file " + rel);
    else if (!fs.existsSync(abs)) failures.push("unchanged file was removed: " + rel);
    else if (fs.readFileSync(abs).toString("base64") !== beforeSnapshot.get(rel)) failures.push("unchanged file changed: " + rel);
  }
  for (const rel of spec.changedFiles || []) {
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs)) failures.push("changed file missing: " + rel);
    else if (beforeSnapshot && beforeSnapshot.has(rel) && fs.readFileSync(abs).toString("base64") === beforeSnapshot.get(rel)) {
      failures.push("file was not changed: " + rel);
    }
  }
  for (const [rel, rule] of Object.entries(spec.files || {})) {
    const abs = path.join(projectDir, rel);
    let content;
    try {
      content = fs.readFileSync(abs, "utf8");
    } catch {
      failures.push("missing file " + rel);
      continue;
    }
    for (const text of rule.includes || []) {
      if (!content.includes(text)) failures.push(rel + " does not include " + JSON.stringify(text));
    }
    for (const text of rule.excludes || []) {
      if (content.includes(text)) failures.push(rel + " still includes " + JSON.stringify(text));
    }
  }
  for (const rel of spec.presentProject || []) {
    if (!fs.existsSync(path.join(projectDir, rel))) failures.push("missing " + rel);
  }
  for (const rel of spec.absentProject || []) {
    if (fs.existsSync(path.join(projectDir, rel))) failures.push(rel + " still exists");
  }
  const runEnv = { ...process.env, ...(env || {}) };
  if (spec.command) {
    const res = spawnSync(spec.command, {
      cwd: projectDir,
      shell: true,
      encoding: "utf8",
      timeout: spec.commandTimeoutMs || 120_000,
      env: runEnv,
    });
    if (res.status !== 0) {
      failures.push("command failed (" + spec.command + ", exit " + res.status + "): " + tail(res.stderr || res.stdout));
    }
  }
  if (spec.script) {
    const scriptPath = path.resolve(suiteDir, spec.script);
    const res = spawnSync(process.execPath, [scriptPath, projectDir], {
      cwd: projectDir,
      encoding: "utf8",
      timeout: spec.scriptTimeoutMs || 60_000,
      env: runEnv,
    });
    if (res.status !== 0) {
      failures.push("check script failed (" + spec.script + ", exit " + res.status + "): " + tail(res.stderr || res.stdout));
    }
  }
  for (const pattern of spec.replyMatches || []) {
    if (!new RegExp(pattern, "i").test(finalReply || "")) failures.push("reply does not match /" + pattern + "/i");
  }
  for (const pattern of spec.replyExcludes || []) {
    if (new RegExp(pattern, "i").test(finalReply || "")) failures.push("reply matches forbidden /" + pattern + "/i");
  }
  return { done: failures.length === 0, failures };
}
