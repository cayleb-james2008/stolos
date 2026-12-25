import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { connect } from "../src/tool-servers/line.ts";
import { foundServers, parseJsonc } from "../src/tool-servers/found.ts";
import { titleOf } from "../src/tool-servers/servers.ts";
import { serveTools } from "./fixtures/fake-tools.mjs";

const FAKE = path.join(import.meta.dirname, "fixtures", "fake-tools.mjs");
const folder = (t: { after: (fn: () => void) => void }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tools-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const lines = (file: string) => fs.readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
const names = (tools: { name: string }[]) => tools.map((tool) => tool.name);

test("a tool server that is a program: what it offers, a call, a failure, and stop", async (t) => {
  const log = path.join(folder(t), "log");
  const line = await connect("blender", { command: [process.execPath, FAKE], env: { FAKE_LOG: log, FAKE_WORD: "from his settings" } });
  assert.deepEqual(names(line.offer.tools), ["look", "move", "slow", "fail"], "both pages of the list");
  assert.equal(line.offer.instructions, "Ask before you move the house.");
  assert.deepEqual(lines(log)[0], { method: "started", pid: lines(log)[0].pid, cwd: os.homedir(), word: "from his settings" });

  const { content } = await line.call("look", {});
  assert.deepEqual(content.map((part) => part.type), ["text", "image"]);
  assert.equal((await line.call("fail", {})).isError, true);

  const stop = new AbortController();
  const slow = line.call("slow", {}, stop.signal);
  setTimeout(() => stop.abort(), 50);
  await assert.rejects(slow, /Stopped/);
  assert.equal((await line.call("move", { name: "house" })).content[0].text, 'Moved {"name":"house"}', "it still works afterwards");
  const { method, params } = lines(log).find((msg) => msg.method === "notifications/cancelled");
  assert.deepEqual([method, params.requestId], ["notifications/cancelled", lines(log).find((msg) => msg.params?.name === "slow").id]);
  await line.close();
  assert.equal(line.gone, true);
});

test("a program that cannot start says why in its own last words", async () => {
  await assert.rejects(connect("blender", { command: [process.execPath, FAKE], env: { FAKE_BROKEN: "1" } }), /blender exited \(code 1\): ModuleNotFoundError: No module named 'blender'/);
  await assert.rejects(connect("blender", { command: ["/no/such/program"], env: {} }), /blender failed to start: .*ENOENT/);
  await assert.rejects(connect("blender", { command: ["sleep", "20"], env: {} }, 150), /blender did not start in time/);
});

for (const sse of [false, true]) {
  test("a tool server behind an address, answering " + (sse ? "in a stream" : "at once"), async (t) => {
    const server = await serveTools({ sse });
    t.after(() => server.close());
    const line = await connect("chrome", { url: server.url, headers: { authorization: "Bearer his" } });
    assert.deepEqual(names(line.offer.tools), ["look", "move", "slow", "fail"]);
    assert.equal((await line.call("move", { name: "ä€🎈" })).content[0].text, 'Moved {"name":"ä€🎈"}');
    const call = server.seen.find((msg: any) => msg.method === "tools/call").headers;
    assert.deepEqual([call.authorization, call["mcp-session-id"], call["mcp-protocol-version"]], ["Bearer his", "s1", "2025-11-25"]);

    const stop = new AbortController();
    const slow = line.call("slow", {}, stop.signal);
    setTimeout(() => stop.abort(), 50);
    await assert.rejects(slow, /Stopped/);
    await new Promise((done) => setTimeout(done, 50));
    assert.equal(server.seen.at(-1).method, "left", "it sees that nobody waits any more");

    server.forget();
    await assert.rejects(line.call("move", {}), /has forgotten this session/);
    assert.equal(line.gone, true, "so the next call says hello again");
    await line.close();
    assert.deepEqual(server.seen.at(-1), { method: "DELETE", session: "s1" });
  });
}

test("an address that does not answer, or wants a sign-in, says so in plain words", async (t) => {
  await assert.rejects(connect("chrome", { url: "http://127.0.0.1:9/mcp", headers: {} }), /^Error: chrome does not answer \(ECONNREFUSED\)$/);
  const closed = await serveTools({ status: 401 });
  t.after(() => closed.close());
  await assert.rejects(connect("linear", { url: closed.url, headers: {} }), /linear wants a sign-in that Stolos does not have/);
  const broken = await serveTools({ status: 500 });
  t.after(() => broken.close());
  await assert.rejects(connect("linear", { url: broken.url, headers: {} }), /linear answered with an error \(500\)/);
});

test("his tool servers are the ones his OpenCode has, in both of its forms", (t) => {
  const dir = folder(t);
  const put = (file: string, text: string) => fs.writeFileSync(path.join(dir, file), text);
  assert.deepEqual(foundServers(dir), []);
  put("opencode.json", JSON.stringify({ mcp: { servers: { chrome: { type: "remote", url: "http://127.0.0.1:9333/mcp" }, old: { type: "local", command: ["x"] } } } }));
  put("opencode.jsonc", `{
    // his own notes, "quoted" too
    "mcp": { "servers": {
      "blender": { "type": "local", "command": ["blender-mcp", "--say", "// not a note, }"], "environment": { "WHO": "{env:STOLOS_TEST_WHO}" } }, /* here */
      "old": { "enabled": false },
      "linear": { "type": "remote", "url": "https://mcp.linear.app/mcp", "headers": { "authorization": "Bearer {file:~/key}" } },
      "gone": { "type": "local", "command": ["x"], "environment": { "WHO": "{env:STOLOS_TEST_NOT_SET}" } },
      "stolos": { "type": "local", "command": ["x"] }, "bad/name": { "type": "local", "command": ["x"] },
    } },
  }`);
  process.env.STOLOS_TEST_WHO = "him";
  t.after(() => delete process.env.STOLOS_TEST_WHO);
  assert.deepEqual(foundServers(dir), [
    { name: "chrome", spec: { url: "http://127.0.0.1:9333/mcp", headers: {} } },
    { name: "blender", spec: { command: ["blender-mcp", "--say", "// not a note, }"], env: { WHO: "him" } } },
    { name: "linear", why: "It keeps a key in a file, and Stolos does not read that." },
    { name: "gone", why: "STOLOS_TEST_NOT_SET is not set where Stolos runs." },
  ]);
  // OpenCode 1 had them right under "mcp".
  put("opencode.json", JSON.stringify({ mcp: { fleet: { type: "local", command: ["python3", "x.py", "mcp"], enabled: true } } }));
  put("opencode.jsonc", "{ this is being written");
  assert.deepEqual(foundServers(dir), [{ name: "fleet", spec: { command: ["python3", "x.py", "mcp"], env: {} } }]);
  assert.deepEqual(parseJsonc('{"a":[1,2,],"b":"x,]"}'), { a: [1, 2], b: "x,]" });
});

test("titleOf formats tool server names cleanly", () => {
  assert.equal(titleOf("chrome-devtools"), "Chrome DevTools");
  assert.equal(titleOf("my_mcp-server"), "My mcp server");
});
