import test from "node:test";
import assert from "node:assert/strict";
import { RpcProcess } from "../src/rpc.ts";

test("an fx that stops reading ends its request and nothing else", async () => {
  const conn = new RpcProcess("fx acp", { command: "bash", args: ["-c", "exec 0<&-; sleep 0.4; exit 3"], cwd: process.cwd() });
  await new Promise((done) => setTimeout(done, 150));
  // Unheard, the write error of a closed pipe ends the whole app.
  await assert.rejects(conn.request("initialize", {}, 5000), /exited \(code 3\)/);
});

test("an ACP request times out instead of hanging forever", async () => {
  const conn = new RpcProcess("fx acp", {
    command: process.execPath,
    args: ["-e", "process.stdin.resume()"],
    cwd: process.cwd(),
  });
  try {
    await assert.rejects(conn.request("initialize", {}, 60), /timed out/);
  } finally {
    conn.close();
  }
});
