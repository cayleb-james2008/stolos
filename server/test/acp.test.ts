import test from "node:test";
import assert from "node:assert/strict";
import { AcpConn } from "../src/acp.ts";

test("an ACP request times out instead of hanging forever", async () => {
  const conn = new AcpConn({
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
