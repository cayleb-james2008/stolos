import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const webRoot = path.join(repoRoot, "web");
const srcRoot = path.join(webRoot, "src");
const fleetDir = path.join(srcRoot, "components", "fleet");
const ideDir = path.join(srcRoot, "ide");

function listSourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(full);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

function resolveIdeTarget(file: string, spec: string): string | null {
  let base: string | null = null;
  if (spec === "@/ide" || spec.startsWith("@/ide/")) base = path.join(srcRoot, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(file), spec);
  if (!base) return null;
  const rel = path.relative(ideDir, base);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) return rel || ".";
  return null;
}

function fleetToIdeEdges(): Array<{ file: string; line: number; spec: string }> {
  const specs: RegExp[] = [
    /\b(?:import|export)\s+(?:type\s+)?[^;]*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  const edges: Array<{ file: string; line: number; spec: string }> = [];
  for (const file of listSourceFiles(fleetDir)) {
    const source = stripComments(fs.readFileSync(file, "utf8"));
    const seen = new Set<string>();
    for (const re of specs) {
      for (const match of source.matchAll(re)) {
        if (!resolveIdeTarget(file, match[1])) continue;
        const line = source.slice(0, match.index).split("\n").length;
        const key = line + ":" + match[1];
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({ file: path.relative(repoRoot, file).replace(/\\/g, "/"), line, spec: match[1] });
      }
    }
  }
  return edges;
}

function runTypeFixture(source: string): { status: number | null; output: string } {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-web-layering-"));
  try {
    fs.symlinkSync(path.join(webRoot, "node_modules"), path.join(tmp, "node_modules"), "dir");
    const fixture = path.join(tmp, "fixture.tsx");
    fs.writeFileSync(fixture, source);
    fs.writeFileSync(
      path.join(tmp, "tsconfig.json"),
      JSON.stringify({
        extends: path.join(webRoot, "tsconfig.json"),
        compilerOptions: {
          noEmit: true,
          types: [],
          paths: { "@/*": [path.join(srcRoot, "*")] },
        },
        include: [fixture],
      }),
    );
    const tsc = path.join(webRoot, "node_modules", ".bin", "tsc");
    const result = spawnSync(tsc, ["-p", path.join(tmp, "tsconfig.json")], { encoding: "utf8" });
    return { status: result.status, output: String(result.stdout || "") + String(result.stderr || "") };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test("fleet layer has zero import edges into the ide screen layer", () => {
  const edges = fleetToIdeEdges();
  assert.deepEqual(
    edges,
    [],
    `expected 0 fleet -> ide import edges, found ${edges.length}: ` +
      edges.map((e) => `${e.file}:${e.line} -> ${e.spec}`).join("; "),
  );
});

test("FleetThread requires renderProof at the type level and accepts a supplied renderer", () => {
  const baseProps = `transcript={transcript} onSendText={async () => {}} onSuggestion={() => {}}`;
  const head = `import { FleetThread } from "@/components/fleet/FleetThread";\nconst transcript: any = {};\n`;
  const missing = runTypeFixture(`${head}export const bad = <FleetThread ${baseProps} />;\n`);
  assert.notEqual(missing.status, 0, "missing renderProof must fail typechecking");
  assert.match(
    missing.output,
    /Property 'renderProof' is missing[\s\S]*FleetThreadProps/,
    "missing renderProof fails with a clear FleetThreadProps error",
  );
  const supplied = runTypeFixture(
    `${head}function Proof() { return null; }\nexport const ok = <FleetThread ${baseProps} renderProof={Proof} />;\n`,
  );
  assert.equal(supplied.status, 0, "FleetThread accepts a supplied renderProof: " + supplied.output);
});
