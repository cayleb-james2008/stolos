// Runs the server tests in one temporary folder of their own and removes it afterwards, also when they are stopped.
// usage: npm test [-- file.test.ts ...]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const root = path.join(import.meta.dirname, "..");
const files = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(path.join(root, "server/test")).filter((f) => f.endsWith(".test.ts")).map((f) => "server/test/" + f);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-test-"));
process.on("exit", () => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

const tests = spawn(process.execPath, ["--test", ...files], { cwd: root, stdio: "inherit", env: { ...process.env, TMPDIR: folder, STOLOS_CLAUDE: "" } }); // never his own Claude Code
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => tests.kill(signal));
tests.on("exit", (code) => process.exit(code ?? 1));
