#!/usr/bin/env node
// A scripted stand-in for `fx acp`. It speaks the same JSON-RPC, edits real files and runs real
// commands wherever Stolos started it (normally inside the box).
// A prompt "go {json}" is the script: {"do":[steps], "then":[[steps of 2nd prompt], ...]}.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";

if (process.argv.includes("--version")) {
  process.stdout.write("0.0.99-fake\n");
  process.exit(0);
}

const permission = process.argv[process.argv.indexOf("--permission-mode") + 1];
const out = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
let cwd = process.cwd();
let notes = "";
let sessionId = "";
let setup = {};
let turn = null;
let later = [];
let seq = 0;
const waiting = new Map();
const chosen = { provider: "codex", model: "gpt-fake", effort: "medium" };

/** Test-only record, in a folder the project ignores. */
function note(kind, data = {}) {
  try {
    fs.mkdirSync(notes, { recursive: true });
    fs.appendFileSync(path.join(notes, "log.jsonl"), JSON.stringify({ kind, pid: process.pid, ...data }) + "\n");
  } catch {
    // the project folder cannot be written
  }
}
const flag = (name) => fs.existsSync(path.join(notes, name));

const update = (u) => out({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: u } });
const say = (text) => update({ sessionUpdate: "agent_message_chunk", messageId: "m" + ++seq, content: { type: "text", text } });
const text = (t) => [{ type: "content", content: { type: "text", text: t } }];

function request(method, params) {
  const id = "c" + ++seq;
  out({ jsonrpc: "2.0", id, method, params: { sessionId, ...params } });
  return new Promise((done) => waiting.set(id, done));
}

async function allowed(toolCall) {
  if (permission !== "ask") return true;
  const res = await request("session/request_permission", {
    toolCall,
    options: [
      { optionId: "a1", name: "Allow", kind: "allow_once" },
      { optionId: "r1", name: "Reject", kind: "reject_once" },
    ],
  });
  note("permission", { outcome: res?.outcome });
  return res?.outcome?.optionId === "a1";
}

async function tool(name, kind, rawInput, work) {
  const call = { toolCallId: "t" + process.pid + "_" + ++seq, name, title: name, kind, rawInput };
  update({ sessionUpdate: "tool_call", ...call, status: "pending" });
  if (!(await allowed({ ...call, status: "pending" }))) {
    update({ sessionUpdate: "tool_call_update", toolCallId: call.toolCallId, status: "failed", content: text("Rejected") });
    return false;
  }
  const done = await work();
  update({ sessionUpdate: "tool_call_update", toolCallId: call.toolCallId, status: "completed", ...done });
  return true;
}

function shell(command) {
  return tool("shell", "execute", { command }, () =>
    new Promise((done) => {
      const child = spawn("bash", ["-c", command], { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] });
      let output = "";
      for (const stream of [child.stdout, child.stderr]) stream.on("data", (c) => (output += c));
      turn.child = child;
      child.on("close", (code) => done({ rawOutput: { exit_code: code ?? 137, stdout: output }, status: code === 0 ? "completed" : "failed" }));
    }),
  );
}

async function mcp(name, args, which) {
  const servers = setup.mcpServers || [];
  const server = (which && (servers.find((s) => s.name === which) ?? servers.find((s) => String(s.url).endsWith("/" + which)))) || servers[0];
  const headers = Object.fromEntries((server?.headers || []).map((h) => [h.name, h.value]));
  const res = await fetch(server.url, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  if (!res.ok) return "HTTP " + res.status;
  return (await res.json()).result?.content?.[0]?.text ?? "";
}

function writeLog(session, lines) {
  const dir = path.join(notes, "home", "sessions", "v2", session);
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, "log.jsonl"), lines.map((l) => JSON.stringify(l) + "\n").join(""));
}

async function helper(h) {
  const child = "child_" + h.name;
  const call = { toolCallId: "sub_" + ++seq, name: "subagent", title: "subagent", kind: "other" };
  update({ sessionUpdate: "tool_call", ...call, status: "pending", rawInput: { action: "message", agent: h.name, profile: h.profile, message: h.task } });
  writeLog(sessionId, [{ kind: "child_spawned", child, data: { agent: h.name } }]);
  writeLog(child, [{ kind: "item", type: "tool_call", data: { call_id: "k1", tool_name: "read_file", arguments_json: JSON.stringify({ path: "value.js" }) } }]);
  update({ sessionUpdate: "tool_call_update", toolCallId: call.toolCallId, status: "completed", content: text('{"ok":true}') });
  await pause(h.ms ?? 100);
  if (h.hang) return new Promise(() => {});
  const report = { agent: h.name, child_id: child, outcome: "completed", output: h.output };
  update({ sessionUpdate: "tool_call_update", toolCallId: call.toolCallId, status: "completed", content: text("Subagent report (" + h.name + ")\n" + JSON.stringify(report)) });
}

async function step(s) {
  if (s.say) return say(s.say);
  if (s.update) return update(s.update);
  if (s.sh) return shell(s.sh);
  // A judge's answer, from what the files really hold.
  if (s.judge) {
    const [file, part] = s.judge;
    let found = "";
    try {
      found = fs.readFileSync(path.join(cwd, file), "utf8");
    } catch {
      // not there, so it is not met
    }
    return say("```json\n" + JSON.stringify({ meets: found.includes(part), why: "read " + file }) + "\n```");
  }
  if (s.once) {
    const mark = path.join(notes, s.once);
    const first = !fs.existsSync(mark);
    if (first) fs.writeFileSync(mark, "");
    for (const inner of first ? s.do : s.else) await step(inner);
    return;
  }
  if (s.write) {
    let [file, content] = s.write;
    // No two processes word it alike.
    content = content.replaceAll("$PID", String(process.pid));
    return tool("write_file", "edit", { path: file, content }, async () => {
      fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
      fs.writeFileSync(path.join(cwd, file), content);
      return { content: text("wrote " + file) };
    });
  }
  if (s.door) {
    const answer = await mcp(s.door[0], s.door[1], s.door[2]);
    note("door", { answer });
    if (s.into) fs.appendFileSync(path.join(cwd, s.into), answer + "\n");
    return say(answer);
  }
  // What it was told when it started, written where the test can read it.
  if (s.system) return fs.writeFileSync(path.join(cwd, s.system), setup.systemPrompt[0].text);
  if (s.blocks) return fs.writeFileSync(path.join(cwd, s.blocks), turn.blocks.join("\n"));
  // As fx does: what it saves about a session in its own folder.
  if (s.session) {
    const sessions = path.join(process.env.HOME, ".fx", "sessions");
    fs.appendFileSync(path.join(cwd, "seen.txt"), fs.readdirSync(sessions).join(",") + "\n");
    return fs.writeFileSync(path.join(sessions, s.session + "_" + process.pid), "what was said");
  }
  if (s.model) {
    const res = await fetch("http://127.0.0.1:4199/m/" + s.model + "/v1/chat/completions", {
      method: "POST",
      headers: { authorization: "Bearer " + (s.token ?? process.env.STOLOS_RUN_TOKEN), "content-type": "application/json" },
      body: "{}",
    });
    note("model", { status: res.status, body: await res.text() });
    // Like fx: keep trying a limit for a while.
    if (res.status === 429 && (s.tries ?? 1) > 1) return (await pause(50), step({ ...s, tries: s.tries - 1 }));
    return;
  }
  if (s.plan) return update({ sessionUpdate: "plan", entries: s.plan });
  if (s.helper) return helper(s.helper);
  if (s.sleep) return pause(s.sleep);
  if (s.steered) {
    while (!turn.steers.length && !turn.took.length) await pause(20);
    if (!turn.took.length) take(turn);
    const got = turn.took.shift();
    return (await handOn(got)) || say("steered: " + got);
  }
  if (s.hang) return new Promise(() => {});
  if (s.exit) process.exit(1);
  if (s.fail) throw new Error(s.fail);
  if (s.quitSoon) return void setTimeout(() => process.exit(0), s.quitSoon);
  if (s.refuseOnce) {
    const mark = path.join(notes, "refused-once");
    if (fs.existsSync(mark)) return say("Done.");
    fs.writeFileSync(mark, "");
    turn.stopReason = "refusal";
    return say(s.refuseOnce);
  }
  if (s.refusal) {
    turn.stopReason = "refusal";
    return say(s.refusal);
  }
}

/** For prompts no test scripts, such as Stolos's own practice: the first entry of .fake-fx/behave.json whose
 *  `match` is in the message and whose `told` (if any) came with it. */
function behaviour(prompt) {
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(path.join(notes, "behave.json"), "utf8"));
  } catch {
    return null;
  }
  const told = turn.blocks.join("\n");
  return list.find((b) => prompt.includes(b.match) && (!b.told || told.includes(b.told)))?.do ?? null;
}

/** Stolos says "to NAME:" meant a helper: his words go to it, and one line says what came back. */
async function handOn(said, came = [said]) {
  const name = /He means the helper "([^"]+)"/.exec(came.join("\n"))?.[1];
  if (!name) return false;
  const words = said.replace(/\n\n\[Stolos[\s\S]*$/, "").replace(/^to [^:]+:\s*/i, "");
  await helper({ name, profile: "helper", task: words, output: "Got it: " + words });
  say(name + " says: Got it: " + words);
  return true;
}

async function run(prompt) {
  if (prompt === "/compact" || prompt.startsWith("/rename ") || (await handOn(prompt, turn.blocks))) return;
  let steps = [{ say: "Hello." }];
  const script = /^go (\{.*\})$/s.exec(prompt);
  if (script) {
    const parsed = JSON.parse(script[1]);
    steps = parsed.do ?? [];
    later = parsed.then ?? [];
  } else if (later.length) steps = later.shift();
  else steps = behaviour(prompt) ?? steps;
  for (const s of steps) {
    if (turn.cancelled) return;
    await step(s);
    // Between two steps fx takes what came in meanwhile.
    while (turn?.steers.length && !turn.cancelled) take(turn);
    for (const added of turn?.took.filter((t) => t.includes("He means the helper")) ?? []) {
      turn.took.splice(turn.took.indexOf(added), 1);
      await handOn(added);
    }
  }
}

/** fx answers a steer when it takes it into the work, not when it arrives. */
function take(mine) {
  const [{ prompt, reply }] = mine.steers.splice(0, 1);
  reply({ stopReason: "end_turn", _meta: { fx: { steering: "absorbed" } } });
  mine.took.push(prompt);
}

/** What the end or a cancel of the work leaves over is refused. */
const leftOver = (mine) => mine.steers.splice(0).forEach(({ refuse }) => refuse("No turn is running"));

const options = () => [
  { id: "provider", name: "Provider", type: "select", currentValue: chosen.provider, options: [] },
  { id: "model", name: "Model", type: "select", currentValue: chosen.model, options: [] },
  { id: "effort", name: "Effort", type: "select", currentValue: chosen.effort, options: [] },
  { id: "mode", name: "Mode", type: "select", currentValue: permission, options: [] },
];

async function handle(msg) {
  const { id, method, params = {} } = msg;
  const reply = (result) => out({ jsonrpc: "2.0", id, result });
  const refuse = (message) => out({ jsonrpc: "2.0", id, error: { code: -32000, message } });
  if (!method) return waiting.get(id)?.(msg.result);
  if (method === "initialize") return reply({ protocolVersion: 1, agentCapabilities: { _meta: { fx: { steering: true } } } });
  if (method === "session/new" || method === "session/resume") {
    setup = params;
    cwd = params.cwd;
    notes = path.join(cwd, ".fake-fx");
    sessionId = params.sessionId || "fake_" + process.pid;
    let settings = null;
    try {
      settings = JSON.parse(fs.readFileSync(path.join(process.env.HOME, ".fx", "settings.json"), "utf8"));
    } catch {
      // none mounted
    }
    note(method, { argv: process.argv.slice(2), token: Boolean(process.env.STOLOS_RUN_TOKEN), settings, system: params.systemPrompt?.[0]?.text, mcp: params.mcpServers });
    if (method === "session/resume" && flag("lose-session")) return refuse("Session not found");
    return reply({ ...(method === "session/new" ? { sessionId } : {}), configOptions: options() });
  }
  if (method === "session/set_config_option") {
    chosen[params.configId] = params.value;
    note("config", { id: params.configId, value: params.value });
    return reply({ configOptions: options() });
  }
  if (method === "session/cancel") {
    note("cancel");
    if (!turn || flag("ignore-cancel")) return;
    turn.cancelled = true;
    if (turn.child?.pid) {
      try {
        process.kill(-turn.child.pid, "SIGKILL");
      } catch {
        // already gone
      }
    }
    leftOver(turn);
    turn.reply({ stopReason: "cancelled" });
    turn = null;
    return;
  }
  if (method === "session/close") return reply({});
  if (method === "session/prompt") {
    const texts = (params.prompt || []).filter((b) => b.type === "text").map((b) => b.text);
    const prompt = texts.find((text) => !text.startsWith("[Stolos") && !text.startsWith("# Preloaded")) ?? texts[0] ?? "";
    if (params._meta?.fx?.steer) {
      note("steer", { text: prompt });
      if (!turn || flag("refuse-steer")) return refuse("No turn is running");
      return void turn.steers.push({ prompt, reply, refuse });
    }
    note("prompt", { text: prompt, images: params.prompt.length - texts.length, blocks: texts });
    const mine = (turn = { steers: [], took: [], cancelled: false, reply, child: null, blocks: texts });
    try {
      await run(prompt);
    } catch (err) {
      note("error", { message: String(err.stack || err) });
      if (turn === mine) refuse(String(err.message || err));
      turn = null;
      return;
    }
    if (turn !== mine) return;
    turn = null;
    leftOver(mine);
    reply({ stopReason: mine.stopReason ?? "end_turn", usage: { used: 10, size: 100, totalTokens: 100 } });
  }
}

// "fx usage" renews the sign-in when the test says it can.
if (process.argv[2] === "usage") {
  const file = process.env.FAKE_LOGIN_FILE;
  fs.appendFileSync(file + ".asked", process.env.FX_PROVIDER + "\n");
  if (fs.existsSync(file + ".slow")) await pause(1500);
  if (fs.existsSync(file + ".renews")) fs.writeFileSync(file, JSON.stringify({ expires_at_ms: Date.now() + 30 * 86_400_000 }));
  process.exit(0);
}

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim()) void handle(JSON.parse(line));
}).on("close", () => process.exit(0));
