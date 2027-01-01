#!/usr/bin/env node
// A scripted stand-in for `claude -p`. It speaks the same two streams of JSON, in the order and shape of Claude Code 2.1,
// edits real files and runs real commands, each through the wrapper it was given, wherever Stolos started it.
// A prompt "go {json}" is the script: {"do":[steps], "then":[[steps of the 2nd prompt], ...]}.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";

const argv = process.argv.slice(2);
const given = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const cwd = process.cwd();
const config = process.env.CLAUDE_CONFIG_DIR;
const notes = path.join(cwd, ".fake-fx");
const ask = given("--permission-mode") === "default";
const sessionId = given("--resume") ?? given("--session-id") ?? randomUUID();
const talk = path.join(config, "projects", "fake", sessionId + ".jsonl");
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const out = (msg) => process.stdout.write(JSON.stringify({ ...msg, session_id: sessionId, uuid: randomUUID() }) + "\n");
const flag = (name) => fs.existsSync(path.join(notes, name));
/** How the sign-in is: from the environment, or in the box, which clears that, from a file beside it. */
const signIn = path.join(process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR, ".how");
const how = process.env.FAKE_CLAUDE ?? (fs.existsSync(signIn) ? fs.readFileSync(signIn, "utf8") : "");

/** Test-only record, in a folder the project ignores. */
function note(kind, data = {}) {
  if (fs.existsSync(notes)) fs.appendFileSync(path.join(notes, "log.jsonl"), JSON.stringify({ kind, engine: "claude", pid: process.pid, ...data }) + "\n");
}

const MODELS = [
  { value: "default", resolvedModel: "claude-opus-5-6", displayName: "Default (recommended)", supportedEffortLevels: ["low", "max"] },
  { value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus", supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"] },
  { value: "haiku", resolvedModel: "claude-haiku-5-5-20261001", displayName: "Haiku", supportedEffortLevels: ["low", "high"] },
  { value: "opus[1m]", resolvedModel: "claude-opus-5-6", displayName: "Opus (1M)", overflow: true },
];
const USAGE = { subscription_type: "max", rate_limits: { five_hour: null, seven_day: { utilization: 67, resets_at: "2026-12-28T06:00:00Z" } } };
const ACCOUNTS = { "signed-out": { tokenSource: "none" }, "paid-key": { apiKeySource: "/login managed key", apiProvider: "firstParty" } };
const LONG = 30_000;

let seq = 0;
let turn = null;
let later = [];
/** His messages that came in while something was running. */
let queue = [];
const waiting = new Map();

const state = (value) => out({ type: "system", subtype: "session_state_changed", state: value });
const life = (id, value) => out({ type: "command_lifecycle", command_uuid: id, state: value });
const usage = { input_tokens: 900, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

/** One reply of the model, piece by piece and then whole. `inside`: the call of the helper that says it, `agent` its number. */
function reply(content, inside = null, agent = undefined) {
  const id = "msg_" + process.pid + "_" + ++seq;
  const event = (e) => !inside && out({ type: "stream_event", event: e, parent_tool_use_id: null });
  event({ type: "message_start", message: { id, usage } });
  content.forEach((part, index) => {
    event({ type: "content_block_start", index, content_block: part.type === "tool_use" ? { ...part, input: {} } : { type: part.type } });
    if (part.type === "text") for (const text of part.text.match(/[\s\S]{1,12}/g) ?? []) event({ type: "content_block_delta", index, delta: { type: "text_delta", text } });
    if (part.type === "thinking") event({ type: "content_block_delta", index, delta: { type: "thinking_delta", thinking: part.thinking } });
    if (part.type === "tool_use") for (const text of JSON.stringify(part.input).match(/[\s\S]{1,40}/g)) event({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: text } });
    out({ type: "assistant", message: { id, role: "assistant", model: inside ? "claude-haiku-5-5-20251001" : "claude-sonnet-5-5", content: [part], usage }, parent_tool_use_id: inside, agent_id: agent });
    event({ type: "content_block_stop", index });
  });
  event({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { ...usage, output_tokens: 100 } });
}
const say = (text, inside, agent) => reply([{ type: "text", text }], inside, agent);

function request(body) {
  const id = "ask_" + ++seq;
  out({ type: "control_request", request_id: id, request: body });
  return new Promise((done) => waiting.set(id, done));
}

/** One call of a tool: said, allowed, done, and its answer sent. `work` gives { text, made, failed }. */
async function tool(name, input, work, inside = null) {
  const id = "toolu_" + process.pid + "_" + ++seq;
  reply([{ type: "tool_use", id, name, input }], inside);
  const answer = ({ text, made, failed = false }) =>
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: text, is_error: failed }] }, parent_tool_use_id: inside, tool_use_result: made ?? (failed ? "Error: " + text : { stdout: text }) });
  if (ask && /^(Bash|Write|Edit)$/.test(name)) {
    const said = await request({ subtype: "can_use_tool", tool_name: name, input, tool_use_id: id });
    note("permission", { said });
    if (said?.behavior !== "allow") return answer({ text: said?.message ?? "no", failed: true });
  }
  const mine = turn;
  mine.open = answer;
  const done = await work(id);
  if (mine.stopped) return;
  mine.open = null;
  answer(done);
  if (!inside) takeIn();
}

const shell = (command, inside) =>
  tool("Bash", { command, description: "run it" }, () => new Promise((done) => {
    const child = spawn(process.env.CLAUDE_CODE_SHELL_PREFIX, [command], { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    turn.child = child;
    let text = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (text += chunk));
    child.on("close", (code) => {
      text = text.trimEnd();
      if (code) return done({ text: "Exit code " + (code ?? 137) + "\n" + text, failed: true });
      if (text.length <= LONG) return done({ text });
      const file = path.join(config, "projects", "fake", sessionId, "tool-results", seq + ".txt");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      done({ text: "<persisted-output>\nOutput too large. Full output saved to: " + file + "\n</persisted-output>", made: { stdout: text.slice(0, LONG), persistedOutputPath: file } });
    });
  }), inside);

function write(name, content) {
  const file_path = path.join(cwd, name);
  const originalFile = fs.existsSync(file_path) ? fs.readFileSync(file_path, "utf8") : null;
  return tool("Write", { file_path, content }, () => {
    fs.mkdirSync(path.dirname(file_path), { recursive: true });
    fs.writeFileSync(file_path, content);
    const [before, after] = [originalFile ?? "", content].map((text) => text.trimEnd().split("\n"));
    let same = before.findIndex((line, n) => line !== after[n]);
    if (same < 0) same = before.length;
    const lines = [...before.slice(0, same).map((l) => " " + l), ...before.slice(same).map((l) => "-" + l), ...after.slice(same).map((l) => "+" + l)];
    return { text: "File written: " + file_path, made: { filePath: file_path, content, originalFile, structuredPatch: originalFile === null ? [] : [{ oldStart: 1, newStart: 1, lines }] } };
  });
}

const door = (name, args, server = "stolos") =>
  tool("mcp__" + server + "__" + name, args, async () => {
    const { url, headers } = JSON.parse(given("--mcp-config")).mcpServers[server];
    const Authorization = headers.Authorization.replace("${STOLOS_RUN_TOKEN}", process.env.STOLOS_RUN_TOKEN);
    const res = await fetch(url, { method: "POST", headers: { Authorization, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
    const text = res.ok ? (await res.json()).result?.content?.[0]?.text ?? "" : "HTTP " + res.status;
    note("door", { text });
    return { text };
  });

const agents = path.join(config, "projects", "fake", sessionId, "subagents");
const HAND_BACK = "[Subagent hand-back] The text below is the final report.\n";
const began = (task_id, tool_use_id, description) => out({ type: "system", subtype: "task_started", task_id, tool_use_id, description, task_type: "local_agent" });

const helper = ({ name, role, task, sh, output }) =>
  tool("Agent", { description: name, subagent_type: role, prompt: task }, async (id) => {
    const agent = "a" + randomUUID().slice(0, 8);
    fs.mkdirSync(agents, { recursive: true });
    fs.writeFileSync(path.join(agents, "agent-" + agent + ".meta.json"), JSON.stringify({ agentType: role, description: name, toolUseId: id }));
    began(agent, id, name);
    if (sh) await shell(sh, id);
    say(output, id);
    return { text: HAND_BACK + output, made: { status: "completed", agentId: agent, content: [{ type: "text", text: output }] } };
  });

/** More words to a helper that has ended: it wakes, and what it says still carries the call it began with. */
function more(name, message) {
  const [file, meta] = fs.readdirSync(agents).map((f) => [f, JSON.parse(fs.readFileSync(path.join(agents, f), "utf8"))]).findLast(([, m]) => m.description === name);
  const to = /^agent-(.+)\.meta\.json$/.exec(file)[1];
  const output = "Got it: " + message;
  if (!given("--tools").split(",").includes("SendMessage")) throw new Error("no tool for this");
  return tool("SendMessage", { to, summary: "More words", message }, async (id) => {
    began(to, id, name);
    say(output, meta.toolUseId, to);
    return { text: '{"success":true,"message":"Resumed agent."}\n' + HAND_BACK + output, made: { success: true, message: "Resumed agent.", inlineHandback: { content: [{ type: "text", text: output }] } } };
  });
}

/** Words of Claude Code itself, which it sends as if the model had said them. */
const own = (text, error) => ({ type: "assistant", message: { id: randomUUID(), model: "<synthetic>", role: "assistant", content: [{ type: "text", text }] }, parent_tool_use_id: null, error });

/** What Claude Code reports when the service says no. */
function refuse({ error, text, limit }) {
  if (limit) out({ type: "rate_limit_event", rate_limit_info: limit });
  out(own(text, error));
  turn.result = { subtype: "success", is_error: true, result: text };
}

function seen(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (err) {
    return err.code;
  }
}

async function step(s) {
  if (s.say) return say(s.say);
  if (s.think) return reply([{ type: "thinking", thinking: s.think }]);
  if (s.sh) return shell(s.sh);
  if (s.write) return write(...s.write);
  if (s.door) return door(...s.door);
  if (s.helper) return helper(s.helper);
  if (s.helpers) return Promise.all(s.helpers.map(helper));
  if (s.more) return more(...s.more);
  if (s.refuse) return refuse(s.refuse);
  if (s.system) return fs.writeFileSync(path.join(cwd, s.system), fs.readFileSync(given("--append-system-prompt-file"), "utf8"));
  if (s.emit) return out(s.emit);
  // What Claude Code itself can see and change, unlike its commands.
  if (s.look) return note("look", { seen: s.look.map(seen) });
  if (s.renew) return fs.writeFileSync(s.renew[0] + ".new", s.renew[1]), fs.renameSync(s.renew[0] + ".new", s.renew[0]);
  if (s.sleep) return pause(s.sleep);
  if (s.hang) return new Promise(() => {});
  if (s.exit) process.exit(1);
  if (s.steered) {
    while (!queue.length) await pause(10);
    takeIn();
    return say("steered: " + turn.steers.join(" | "));
  }
}

/** Between two steps his new messages become part of the work. */
function takeIn() {
  for (const { id, texts } of queue.splice(0)) {
    life(id, "started");
    turn.ids.push(id);
    turn.steers.push(texts.join(" "));
  }
}

function end(how, result = {}) {
  const { ids } = turn;
  out({ type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: "", usage, ...turn.result, ...result });
  for (const id of ids) life(id, how);
  turn = null;
  state("idle");
}

async function work({ id, texts, images }) {
  state("running");
  life(id, "queued");
  life(id, "started");
  const mine = (turn = { ids: [id], steers: [], open: null, child: null, stopped: false, result: {} });
  const prompt = texts.find((text) => !text.startsWith("[Stolos")) ?? "";
  note("prompt", { text: prompt, blocks: texts, images });
  fs.mkdirSync(path.dirname(talk), { recursive: true });
  fs.appendFileSync(talk, JSON.stringify({ texts }) + "\n");
  let steps = [{ say: "Hello." }];
  const script = /^go (\{.*\})$/s.exec(prompt);
  if (script) ({ do: steps = [], then: later = [] } = JSON.parse(script[1]));
  else if (prompt === "/compact") steps = flag("no-compact") ? [{ emit: own("Error: No messages to compact") }] : [{ emit: { type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "manual", post_tokens: 50 } } }];
  else if (later.length) steps = later.shift();
  // Stolos says "to NAME:" meant a helper: his words go to it, and one line says what came back.
  const name = /He means the helper "([^"]+)"/.exec(texts.join("\n"))?.[1];
  const words = prompt.replace(/^to [^:]+:\s*/i, "");
  if (name) steps = [{ more: [name, words] }, { say: name + " says: Got it: " + words }];
  for (const s of steps) {
    await step(s);
    if (mine.stopped) return;
  }
  end("completed");
  if (queue.length) await work(queue.shift());
}

function interrupt({ cancel_queued }) {
  note("interrupt", { cancel_queued });
  if (!turn || flag("ignore-cancel")) return { still_queued: [] };
  turn.stopped = true;
  try {
    if (turn.child) process.kill(-turn.child.pid, "SIGKILL");
  } catch {
    // already gone
  }
  turn.open?.({ text: "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit).", failed: true });
  for (const { id } of queue.splice(0)) life(id, "cancelled");
  end("cancelled", { subtype: "error_during_execution", is_error: true });
  return { still_queued: [] };
}

function control({ request_id, request: r }) {
  const answer = (response) => out({ type: "control_response", response: { subtype: "success", request_id, response } });
  if (r.subtype === "initialize") return answer({ models: MODELS, account: ACCOUNTS[how] ?? { subscriptionType: "Claude Max" } });
  if (r.subtype === "get_usage") return answer(USAGE);
  if (r.subtype === "get_context_usage") return answer({ autoCompactThreshold: 160_000, maxTokens: 200_000 });
  if (r.subtype === "generate_session_title") return answer({ title: "Title for " + r.description.slice(0, 20) });
  note(r.subtype, r);
  answer(r.subtype === "interrupt" ? interrupt(r) : {});
}

if (how === "broken") {
  process.stderr.write("This is not going to work\n");
  process.exit(1);
}
if (given("--resume") && !fs.existsSync(talk)) {
  process.stderr.write("No conversation found with session ID: " + sessionId + "\n");
  process.exit(1);
}
note("start", { argv, resumed: Boolean(given("--resume")), vars: Object.keys(process.env), home: fs.readdirSync(process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR), toolSearch: process.env.ENABLE_TOOL_SEARCH });

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.type === "control_request") return control(msg);
  if (msg.type === "control_response") return waiting.get(msg.response.request_id)?.(msg.response.response);
  if (flag("die")) {
    fs.rmSync(path.join(notes, "die"));
    process.exit(1);
  }
  const texts = msg.message.content.filter((part) => part.type === "text").map((part) => part.text);
  const mail = { id: msg.uuid, texts, images: msg.message.content.length - texts.length };
  if (!turn) return void work(mail);
  life(mail.id, "queued");
  note("steer", { text: texts[0], blocks: texts, images: mail.images, priority: msg.priority });
  queue.push(mail);
}).on("close", () => process.exit(0));
