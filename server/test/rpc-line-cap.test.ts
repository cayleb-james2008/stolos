import test from "node:test";
import assert from "node:assert/strict";
import { RpcProcess } from "../src/rpc.ts";

test("an oversized ACP line closes the connection instead of being buffered and parsed", async () => {
  const script =
    "process.stdout.write('x'.repeat(17 * 1024 * 1024) + '\\n');" +
    "process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) + '\\n');" +
    "setTimeout(() => {}, 30000);";
  const conn = new RpcProcess("fx acp", { command: process.execPath, args: ["-e", script], cwd: process.cwd() });
  let logged = "";
  conn.onLog = (line) => {
    logged += line;
  };
  try {
    await assert.rejects(conn.request("initialize", {}, 8000), /exited|closed|too large/i);
    assert.match(logged, /too large/i);
  } finally {
    conn.close();
  }
});