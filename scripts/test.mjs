// Runs the server tests in one temporary folder of their own and removes it afterwards, also when they are stopped.
// What hangs is ended and named: a test or a whole file after 10 minutes, everything after 15. The longest file takes
// about one minute, and more than two on a busy computer.
// usage: npm test [-- file.test.ts ...]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const root = path.join(import.meta.dirname, "..");
const files = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(path.join(root, "server/test")).filter((f) => f.endsWith(".test.ts")).map((f) => "server/test/" + f);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-test-"));
process.on("exit", () => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

// No test may show a notification on his screen: what would have been shown goes to a file.
const bin = path.join(folder, "bin");
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, "notify-send"), "#!/bin/sh\nprintf '%s\\n' \"$*\" >> \"" + folder + "/notified\"\n", { mode: 0o755 });
// Never his own Claude Code, nor the chats in his OpenCode.
const env = { ...process.env, TMPDIR: folder, STOLOS_CLAUDE: "", STOLOS_OPENCODE_SERVICE: "off", PATH: bin + path.delimiter + process.env.PATH };

const tests = spawn(process.execPath, ["--test", "--test-timeout=600000", ...files], { cwd: root, stdio: "inherit", env });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => tests.kill(signal));
setTimeout(() => {
  console.error("Not finished after 15 minutes. What still runs is named below.");
  tests.kill("SIGTERM");
}, 15 * 60_000).unref();
tests.on("exit", (code) => process.exit(code ?? 1));
