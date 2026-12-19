#!/usr/bin/env node
// Fake fx whose initialize always fails; used to prove engine cleanup on handshake failure.
import fs from "node:fs";
import readline from "node:readline";

if (process.argv.includes("--version")) {
  process.stdout.write("0.0.0-bad\n");
  process.exit(0);
}
if (process.env.FAKE_FX_PIDFILE) {
  try {
    fs.appendFileSync(process.env.FAKE_FX_PIDFILE, process.pid + "\n");
  } catch {
    // ignore
  }
}
const out = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.method === "initialize") {
    out({ jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: "boom" } });
    return;
  }
  if (msg.id !== undefined) out({ jsonrpc: "2.0", id: msg.id, result: {} });
});
rl.on("close", () => process.exit(0));
