// Plays a tool server (MCP), as a program or behind an address. FAKE_LOG keeps what it was asked.
//   node fake-tools.mjs            as a program
//   serveTools({ sse, forget })    behind an address, for a test in this process
import fs from "node:fs";
import http from "node:http";
import { createInterface } from "node:readline";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const TOOLS = [
  { name: "look", description: "A picture of the scene.", inputSchema: { type: "object", properties: {} } },
  { name: "move", description: "Moves an object.", inputSchema: { type: "object", properties: { name: { type: "string" }, url: { type: "string" } } } },
  { name: "slow", description: "Takes until it is stopped.", inputSchema: { type: "object", properties: {} } },
  { name: "fail", description: "Does not work.", inputSchema: { type: "object", properties: {} } },
];

/** The answer to one message; undefined for one that gets none. */
export function answer(msg, log = () => {}) {
  if (msg.method === undefined) return undefined;
  log(msg);
  const result = (value) => ({ jsonrpc: "2.0", id: msg.id, result: value });
  if (msg.id === undefined) return undefined;
  if (msg.method === "initialize") return result({ protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" }, instructions: "Ask before you move the house." });
  // Two pages, as a server with many tools sends them.
  if (msg.method === "tools/list") return result(msg.params?.cursor ? { tools: TOOLS.slice(2) } : { tools: TOOLS.slice(0, 2), nextCursor: "more" });
  if (msg.method !== "tools/call") return { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Unknown method" } };
  const { name, arguments: args } = msg.params;
  if (name === "look") return result({ content: [{ type: "text", text: "Here it is." }, { type: "image", data: PNG, mimeType: "image/png" }] });
  if (name === "slow") return undefined;
  if (name === "fail") return result({ content: [{ type: "text", text: "Blender is not open." }], isError: true });
  return result({ content: [{ type: "text", text: "Moved " + JSON.stringify(args) }] });
}

export function serveTools({ sse = false, status = 0 } = {}) {
  const seen = [];
  let session = "s1";
  const server = http.createServer(async (req, res) => {
    let text = "";
    for await (const part of req) text += part;
    if (req.method !== "POST") return void res.writeHead(req.method === "DELETE" ? 200 : 405).end(seen.push({ method: req.method, session: req.headers["mcp-session-id"] }) && "");
    const msg = JSON.parse(text);
    if (status) return void res.writeHead(status).end();
    if (msg.method !== "initialize" && req.headers["mcp-session-id"] !== session) return void res.writeHead(404, { "content-type": "application/json" }).end('{"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"Session not found"}}');
    const out = answer(msg, (m) => seen.push({ ...m, headers: req.headers }));
    if (msg.id === undefined || msg.method === undefined) return void res.writeHead(202).end();
    if (!out) return void res.on("close", () => seen.push({ method: "left" }));
    if (!sse) return void res.writeHead(200, { "content-type": "application/json", "mcp-session-id": session }).end(JSON.stringify(out));
    res.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": session });
    res.write(": hello\r\n\r\nevent: message\r\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\",\"params\":{}}\r\n\r\ndata: {\"jsonrpc\":\"2.0\",\"id\":\"q1\",\"method\":\"ping\"}\r\n\r\n");
    // In two parts, cut in the middle of the message.
    const whole = "event: message\r\ndata: " + JSON.stringify(out) + "\r\n\r\n";
    res.write(whole.slice(0, 40));
    setTimeout(() => res.end(whole.slice(40)), 20);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ url: "http://127.0.0.1:" + server.address().port + "/mcp", seen, forget: () => (session = "s2"), close: () => (server.closeAllConnections(), server.close()) })));
}

if (process.argv[1] === import.meta.filename) {
  const log = (msg) => process.env.FAKE_LOG && fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(msg) + "\n");
  if (process.env.FAKE_BROKEN) {
    console.error("Traceback\nModuleNotFoundError: No module named 'blender'");
    process.exit(1);
  }
  log({ method: "started", pid: process.pid, cwd: process.cwd(), word: process.env.FAKE_WORD });
  for await (const line of createInterface({ input: process.stdin })) {
    const out = answer(JSON.parse(line), log);
    if (out) process.stdout.write(JSON.stringify(out) + "\n");
  }
}
