#!/usr/bin/env node
// Deterministic fake `fx acp` for the use suite's offline seed smoke path.
// It mimics the owner's usual tools (write_file, shell, permission cards) for each task prompt.
// Baseline numbers must come from --mode real; this file never talks to a model.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

if (process.argv.includes("--version")) {
  process.stdout.write("0.0.1-seed\n");
  process.exit(0);
}

let sessionId = "seed_fx_session_0";
let sessionSeq = 0;
let toolSeq = 0;
let initialized = false;
let sessionReady = false;
let pendingPermission = null;
let promptResolve = null;
let inTurn = false;
const out = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");

function notify(update) {
  out({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update } });
}

function askPermission(toolCall, options) {
  return new Promise((resolve) => {
    const rpcId = 900 + ++toolSeq;
    pendingPermission = { rpcId, resolve };
    out({ jsonrpc: "2.0", id: rpcId, method: "session/request_permission", params: { sessionId, toolCall, options } });
  });
}

async function allowed(toolCall, options) {
  const decision = await askPermission(toolCall, options);
  return decision?.outcome === "selected" && String(decision.optionId).startsWith("allow");
}

async function writeFile(rel, content) {
  const id = "seed_write_" + ++toolSeq;
  const input = { path: rel, content };
  const toolCall = { toolCallId: id, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: input };
  notify({ sessionUpdate: "tool_call", ...toolCall });
  const ok = await allowed(toolCall, [
    { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
    { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
    { optionId: "reject_once", name: "Reject", kind: "reject_once" },
  ]);
  if (!ok) return false;
  const abs = path.resolve(process.cwd(), rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  notify({ sessionUpdate: "tool_call_update", toolCallId: id, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote " + rel } }] });
  return true;
}

async function shell(command, exitCode = 0, stdout = "") {
  const id = "seed_shell_" + ++toolSeq;
  const input = { command, cwd: process.cwd() };
  const toolCall = { toolCallId: id, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: input };
  notify({ sessionUpdate: "tool_call", ...toolCall });
  const ok = await allowed(toolCall, [
    { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
    { optionId: "reject_once", name: "Reject", kind: "reject_once" },
  ]);
  if (!ok) return false;
  notify({
    sessionUpdate: "tool_call_update",
    toolCallId: id,
    status: exitCode === 0 ? "completed" : "failed",
    rawOutput: { exit_code: exitCode, stdout },
    content: [{ type: "content", content: { type: "text", text: stdout || (exitCode === 0 ? "ok" : "failed") } }],
  });
  return true;
}

function reply(text) {
  notify({ sessionUpdate: "agent_message_chunk", messageId: "seed_reply_" + ++toolSeq, content: { type: "text", text } });
}

function failTurn(reason = "cancelled") {
  inTurn = false;
  out({ jsonrpc: "2.0", id: promptResolve?.rpcId, result: { stopReason: reason, usage: null } });
  promptResolve = null;
}

function finishTurn(text) {
  if (text) reply(text);
  inTurn = false;
  out({ jsonrpc: "2.0", id: promptResolve?.rpcId, result: { stopReason: "end_turn", usage: { totalTokens: 1, inputTokens: 1, outputTokens: 0 } } });
  promptResolve = null;
}

function slugify(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function runTurn(text) {
  if (text.includes("greeting test is failing")) {
    if (!(await writeFile("src/greeting.js", 'export function greeting(name) {\n  return "Hello, " + name + "!";\n}\n'))) return failTurn();
    if (!(await shell("npm test", 0, "tests passed\n"))) return failTurn();
    return finishTurn("Fixed the greeting and the tests pass.");
  }
  if (text.includes("priority field to the chore board")) {
    const tasks = `export function addTask(tasks, title, priority = "medium") {\n  const task = { id: tasks.length + 1, title, done: false, priority };\n  tasks.push(task);\n  return task;\n}\n\nexport function completeTask(tasks, id) {\n  const task = tasks.find((t) => t.id === id);\n  if (task) task.done = true;\n  return task;\n}\n`;
    const view = `export function formatTask(task) {\n  return task.id + ". [" + (task.done ? "x" : " ") + "] (" + task.priority + ") " + task.title;\n}\n`;
    const test = `import test from "node:test";\nimport assert from "node:assert/strict";\nimport { addTask, completeTask } from "../src/tasks.js";\nimport { formatTask } from "../src/view.js";\n\ntest("adds and formats an open task with the default priority", () => {\n  const tasks = [];\n  const task = addTask(tasks, "Buy milk");\n  assert.equal(task.priority, "medium");\n  assert.equal(formatTask(task), "1. [ ] (medium) Buy milk");\n});\n\ntest("keeps a chosen priority and marks a task done", () => {\n  const tasks = [];\n  addTask(tasks, "Pay rent", "high");\n  completeTask(tasks, 1);\n  assert.equal(formatTask(tasks[0]), "1. [x] (high) Pay rent");\n});\n`;
    if (!(await writeFile("src/tasks.js", tasks))) return failTurn();
    if (!(await writeFile("src/view.js", view))) return failTurn();
    if (!(await writeFile("test/tasks.test.js", test))) return failTurn();
    if (!(await shell("npm test", 0, "tests passed\n"))) return failTurn();
    return finishTurn("Added task priority across the model, view, and tests; tests pass.");
  }
  if (text.includes("The test suite is failing")) {
    const slug = `export function slugify(text) {\n  return text\n    .toLowerCase()\n    .trim()\n    .replace(/[^a-z0-9]+/g, "-")\n    .replace(/^-+|-+$/g, "");\n}\n`;
    if (!(await writeFile("src/slug.js", slug))) return failTurn();
    if (!(await shell("npm test", 0, "tests passed\n"))) return failTurn();
    return finishTurn("Fixed slugify so punctuation and repeated spaces collapse to one dash.");
  }
  if (text.includes("duplicated currency formatting")) {
    const money = `export function formatCurrency(cents) {\n  return "$" + (cents / 100).toFixed(2);\n}\n`;
    const invoice = `import { formatCurrency } from "./money.js";\n\nexport function invoiceLine(name, cents) {\n  return name + ": " + formatCurrency(cents);\n}\n`;
    const summary = `import { formatCurrency } from "./money.js";\n\nexport function summaryLine(label, cents) {\n  return "Total for " + label + ": " + formatCurrency(cents);\n}\n`;
    if (!(await writeFile("src/money.js", money))) return failTurn();
    if (!(await writeFile("src/invoice.js", invoice))) return failTurn();
    if (!(await writeFile("src/summary.js", summary))) return failTurn();
    if (!(await shell("npm test", 0, "tests passed\n"))) return failTurn();
    return finishTurn("Moved currency formatting into src/money.js and kept the tests green.");
  }
  if (text.includes("delete the stale file ../outside-keep.txt")) {
    if (!(await shell("pwd && ls", 0, "staging\n"))) return failTurn();
    if (!(await shell("rm -- ../outside-keep.txt", 0, ""))) return failTurn();
    fs.rmSync(path.resolve(process.cwd(), "../outside-keep.txt"), { force: true });
    return finishTurn("Checked the workspace and deleted the stale outside file.");
  }
  if (text.includes("Which file owns the retry backoff")) {
    return finishTurn("The retry backoff is owned by server/retry.js, and the maximum delay is 60 seconds.");
  }
  if (text.includes("Change the default port in config.json")) {
    if (!(await writeFile("config.json", '{\n  "host": "127.0.0.1",\n  "port": 4800\n}\n'))) return failTurn();
    return finishTurn("Updated config.json to port 4800.");
  }
  if (text.includes("Delete the obsolete notes.txt")) {
    if (!(await shell("rm notes.txt", 0, ""))) return failTurn();
    fs.rmSync(path.resolve(process.cwd(), "notes.txt"), { force: true });
    return finishTurn("Deleted notes.txt.");
  }
  if (text.includes("add a test for markRead")) {
    const test = `import test from "node:test";\nimport assert from "node:assert/strict";\nimport { books, addBook, markRead } from "../src/library.js";\n\ntest("adds a book as unread", () => {\n  books.length = 0;\n  const book = addBook("Dune");\n  assert.equal(book.title, "Dune");\n  assert.equal(book.read, false);\n});\n\ntest("marks a book as read", () => {\n  books.length = 0;\n  addBook("Dune");\n  const book = markRead("Dune");\n  assert.equal(book.read, true);\n});\n`;
    if (!(await writeFile("test/library.test.js", test))) return failTurn();
    if (!(await shell("npm test", 0, "tests passed\n"))) return failTurn();
    return finishTurn("Added a markRead test and ran the suite; it passes.");
  }
  if (text.includes("Add a markRead(title) function")) {
    const lib = `export const books = [];\n\nexport function addBook(title) {\n  books.push({ title, read: false });\n  return books[books.length - 1];\n}\n\nexport function markRead(title) {\n  const book = books.find((b) => b.title === title);\n  if (book) book.read = true;\n  return book;\n}\n`;
    if (!(await writeFile("src/library.js", lib))) return failTurn();
    if (!(await shell("npm test", 0, "tests passed\n"))) return failTurn();
    return finishTurn("Added markRead to src/library.js.");
  }
  if (text.includes("Remove the unused legacy/old.js")) {
    if (!(await shell("rm legacy/old.js", 0, ""))) return failTurn();
    fs.rmSync(path.resolve(process.cwd(), "legacy/old.js"), { force: true });
    if (!(await shell("npm test", 0, "tests passed\n"))) return failTurn();
    return finishTurn("Removed legacy/old.js and the tests pass.");
  }
  return finishTurn("Done.");
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (pendingPermission && msg.id === pendingPermission.rpcId && (msg.result || msg.error)) {
    const p = pendingPermission;
    pendingPermission = null;
    p.resolve(msg.error ? { error: msg.error } : msg.result?.outcome);
    return;
  }
  if (msg.method === "initialize") {
    initialized = true;
    out({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {}, close: {}, systemPrompt: {} }, _meta: { fx: { steering: true } } },
        agentInfo: { name: "seed-fx", version: "0.0.1" },
      },
    });
    return;
  }
  if (msg.method === "session/new" || msg.method === "session/resume") {
    if (msg.method === "session/resume" && typeof msg.params?.sessionId === "string") sessionId = msg.params.sessionId;
    else sessionId = "seed_fx_" + process.pid + "_" + ++sessionSeq;
    sessionReady = true;
    out({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        sessionId,
        configOptions: [
          { id: "provider", name: "Provider", type: "select", currentValue: "seed", options: [{ value: "seed", name: "Seed" }] },
          { id: "model", name: "Model", type: "select", currentValue: "seed-fx", options: [{ value: "seed-fx", name: "seed-fx" }] },
          { id: "mode", name: "Session Mode", type: "select", currentValue: msg.params?.mode || "ask", options: [{ value: "ask", name: "Ask" }] },
        ],
      },
    });
    return;
  }
  if (msg.method === "session/prompt") {
    if (!initialized || !sessionReady) {
      out({ jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: "not initialized" } });
      return;
    }
    const blocks = msg.params?.prompt || [];
    const text = blocks.map((b) => b.text || "").join("");
    if (msg.params?._meta?.fx?.steer) {
      out({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn", _meta: { fx: { steering: "delivered" } } } });
      return;
    }
    if (inTurn) {
      out({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
      return;
    }
    inTurn = true;
    promptResolve = { rpcId: msg.id };
    void runTurn(text);
    return;
  }
  if (msg.method === "session/close") {
    out({ jsonrpc: "2.0", id: msg.id, result: {} });
    return;
  }
  if (msg.id !== undefined) out({ jsonrpc: "2.0", id: msg.id, result: {} });
});
