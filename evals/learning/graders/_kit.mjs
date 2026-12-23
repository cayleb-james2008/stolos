import path from "node:path";
import { pathToFileURL } from "node:url";

/** A small blind grader: named checks, one JSON object on stdout. The grader never sees the arm or run id. */
export function makeGrader() {
  const checks = [];
  const check = (name, fn) => checks.push({ name, fn });
  const run = async () => {
    const out = [];
    for (const { name, fn } of checks) {
      try {
        await fn();
        out.push({ name, ok: true });
      } catch (err) {
        out.push({ name, ok: false, detail: String(err?.message ?? err).slice(0, 400) });
      }
    }
    console.log(JSON.stringify({ checks: out }));
  };
  return { check, run };
}

export const projectDir = path.resolve(process.env.PROJECT ?? "");
export const projectFile = (relative) => path.join(projectDir, relative);
export const projectURL = (relative) => pathToFileURL(projectFile(relative)).href;
