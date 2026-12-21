import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readSection(name) {
  const text = fs.readFileSync(path.join(root, "config.ini"), "utf8");
  const start = text.indexOf("[" + name + "]");
  if (start < 0) return {};
  const rest = text.slice(start + name.length + 2);
  const next = rest.indexOf("[");
  const body = next >= 0 ? rest.slice(0, next) : rest;
  const values = {};
  for (const line of body.split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    values[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return values;
}

export function readCliConfig() {
  const values = readSection("cli");
  return { verbosity: values.verbosity, color: values.color === "true" };
}
