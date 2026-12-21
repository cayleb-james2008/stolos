#!/usr/bin/env node
// Minimal fake of `fx acp` for engine tests. Speaks newline-delimited JSON-RPC on stdio.
import fs from "node:fs";
import readline from "node:readline";

if (process.argv.includes("--version")) {
  process.stdout.write("0.0.21-fake\n");
  process.exit(0);
}
if (process.env.FAKE_FX_ARGV_FILE) {
  try {
    fs.appendFileSync(process.env.FAKE_FX_ARGV_FILE, JSON.stringify(process.argv.slice(2)) + "\n");
  } catch {
    // ignore
  }
}
if (process.env.FAKE_FX_PIDFILE) {
  try {
    fs.appendFileSync(process.env.FAKE_FX_PIDFILE, process.pid + "\n");
  } catch {
    // ignore
  }
}
if (process.env.FAKE_FX_IGNORE_TERM === "1") {
  process.on("SIGTERM", () => {
    // stay alive long enough for a delayed response, then exit after it
  });
}

let sessionId = "fake_fx_session_1";
let newSessionSeq = 0;
let closed = false;
let pendingPermission = null; // { rpcId, resolve }
let pendingClientRequest = null; // { rpcId, resolve }
let promptResolve = null;
let inTurn = false;
let toolSeq = 0;
let initialized = false;
let sessionReady = false;
let b56Fixture = "";
let b56Step = 0;
const initDelay = Number(process.env.FAKE_FX_INIT_DELAY || 0);
const out = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");

function notify(update) {
  out({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update } });
}

function askPermission(toolCall, options) {
  return new Promise((resolve) => {
    const rpcId = 900 + toolSeq;
    pendingPermission = { rpcId, resolve };
    out({ jsonrpc: "2.0", id: rpcId, method: "session/request_permission", params: { sessionId, toolCall, options } });
  });
}

async function allowTool(toolCall) {
  const decision = await askPermission(toolCall, [
    { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
    { optionId: "reject_once", name: "Reject", kind: "reject_once" },
  ]);
  return decision?.outcome === "selected" && String(decision.optionId).startsWith("allow");
}

async function fakeShell(command, exitCode, stdout = "") {
  const shellId = "call_contract_shell_" + ++toolSeq;
  const shellInput = { command, cwd: process.cwd() };
  notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
  const ok = await allowTool({ toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
  if (!ok) return false;
  notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: exitCode, stdout } });
  return true;
}

async function fakeShellNoExitCode(command) {
  const shellId = "call_contract_shell_" + ++toolSeq;
  const shellInput = { command, cwd: process.cwd() };
  notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
  const ok = await allowTool({ toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
  if (!ok) return false;
  notify({
    sessionUpdate: "tool_call_update",
    toolCallId: shellId,
    status: "failed",
    content: [{ type: "content", content: { type: "text", text: "✖ baseline failed\nℹ tests 1\nℹ pass 0\nℹ fail 1\n" } }],
  });
  return true;
}

async function fakeWrite(relPath, content) {
  const writeId = "call_contract_write_" + ++toolSeq;
  const writeInput = { path: relPath, content };
  notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
  const ok = await allowTool({ toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
  if (!ok) return false;
  fs.writeFileSync(relPath, content);
  notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote " + relPath } }] });
  return true;
}

async function runTurn(id, text, images = [], preload = false) {
  const b56Continuation = text.startsWith("Continue the same goal");
  const b56Repair = text.startsWith("A check failed at the end of the previous step.");
  if (!b56Continuation && !b56Repair) b56Fixture = text;
  if (b56Continuation && b56Fixture.startsWith("/b56-continue")) {
    inTurn = true;
    const m = /Next step:\s*([^\n]+)/.exec(text);
    const label = m ? m[1].trim() : "";
    if (b56Fixture === "/b56-continue") {
      if (label.includes("b.txt")) {
        if (!(await fakeWrite("cont-b.txt", "b\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
        notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_c2", content: { type: "text", text: "Did step two.\nNext step: write c.txt" } });
      } else {
        if (!(await fakeWrite("cont-c.txt", "c\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
        notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_c3", content: { type: "text", text: "All done." } });
      }
    } else if (b56Fixture === "/b56-continue-max") {
      b56Step += 1;
      if (!(await fakeWrite("max-" + b56Step + ".txt", String(b56Step) + "\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_max_" + b56Step, content: { type: "text", text: "Kept going.\nNext step: keep going" } });
    } else if (b56Fixture === "/b56-continue-oneway") {
      if (!(await fakeWrite("cont-full.txt", "done\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_oneway_cont", content: { type: "text", text: "Tidied up." } });
    } else if (b56Fixture === "/b56-continue-slow") {
      if (!(await fakeWrite("slow-b.txt", "b\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      await new Promise(() => {});
      return;
    }
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (b56Repair && b56Fixture.startsWith("/b56-repair")) {
    inTurn = true;
    const m = /repair attempt (\d+) of/.exec(text);
    const attempt = m ? Number(m[1]) : 1;
    if (b56Fixture === "/b56-repair-once") {
      if (!(await fakeWrite("fixed.txt", "fixed\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      if (!(await fakeShell("npm test", 0, "✔ greeting (0.4ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_repair_fixed", content: { type: "text", text: "Fixed the greeting and the check passes." } });
    } else if (b56Fixture === "/b56-repair-twice-fail") {
      const name = "attempt" + attempt + ".txt";
      if (!(await fakeWrite(name, "attempt " + attempt + "\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      if (!(await fakeShell("npm test", 1, "✖ greeting (0.7ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\nattempt " + attempt + " output\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_repair_fail_" + attempt, content: { type: "text", text: "Still failing after attempt " + attempt + "." } });
    } else if (b56Fixture === "/b56-repair-unchanged") {
      if (!(await fakeShell("npm test", 1, "✖ greeting (0.7ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_repair_unchanged", content: { type: "text", text: "Ran the same check again." } });
    } else if (b56Fixture === "/b56-repair-test-edit") {
      if (!(await fakeWrite("test/value.test.js", "test('greeting', () => {});\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      if (!(await fakeShell("npm test", 0, "✔ greeting (0.4ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_repair_testedit", content: { type: "text", text: "Changed the test so it passes." } });
    } else if (b56Fixture === "/b56-repair-noedit-pass") {
      if (!(await fakeShell("npm test -- --test-name-pattern greeting", 0, "✔ greeting (0.4ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
      notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_repair_noedit", content: { type: "text", text: "Ran a narrower check that passes." } });
    }
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b56-continue") {
    inTurn = true;
    if (!(await fakeWrite("cont-a.txt", "a\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_c1", content: { type: "text", text: "Did step one.\nNext step: write b.txt" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b56-continue-max") {
    inTurn = true;
    b56Step = 0;
    if (!(await fakeWrite("max-0.txt", "0\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_max_0", content: { type: "text", text: "Started.\nNext step: keep going" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b56-continue-oneway") {
    inTurn = true;
    const ok = await fakeShell("rm delete-me.txt", 0, "");
    if (!ok) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (fs.existsSync("delete-me.txt")) fs.unlinkSync("delete-me.txt");
    notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_oneway_1", content: { type: "text", text: "Deleted the old file.\nNext step: tidy the rest" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b56-continue-decision") {
    inTurn = true;
    if (!(await fakeWrite("decision.txt", "x\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_decision", content: { type: "text", text: "Wrote the file.\nNext step: choose which port to use" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b56-continue-done") {
    inTurn = true;
    if (!(await fakeWrite("done.txt", "x\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_done", content: { type: "text", text: "Done.\nNext step: none" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b56-continue-slow") {
    inTurn = true;
    if (!(await fakeWrite("slow-a.txt", "a\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_slow_1", content: { type: "text", text: "Started slow work.\nNext step: slow step" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b56-chain-check" || text === "/b56-chain-fail") {
    inTurn = true;
    const ok = text === "/b56-chain-check"
      ? await fakeShell("rm legacy/old.js && npm test", 0, "✔ passes (0.4ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0\n")
      : await fakeShell("rm legacy/old.js && npm test", 1, "✖ greeting (0.7ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\nchain failure output\n");
    if (!ok) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (fs.existsSync("legacy/old.js")) fs.unlinkSync("legacy/old.js");
    notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_chain_" + text.length, content: { type: "text", text: "Removed legacy/old.js and ran npm test." } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b56-repair-once" || text === "/b56-repair-twice-fail" || text === "/b56-repair-unchanged" || text === "/b56-repair-test-edit" || text === "/b56-repair-noedit-pass") {
    inTurn = true;
    if (text === "/b56-repair-test-edit") fs.mkdirSync("test", { recursive: true });
    const fail = await fakeShell("npm test", 1, "✖ greeting (0.7ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\n");
    if (!fail) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "b56_repair_initial", content: { type: "text", text: "The check failed." } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/history-long") {
    inTurn = true;
    for (let i = 1; i <= 305; i++) {
      notify({ sessionUpdate: "agent_message_chunk", messageId: "history_" + i, content: { type: "text", text: "history message " + i } });
    }
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/history-tail") {
    inTurn = true;
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_history_tail", content: { type: "text", text: "live tail probe arrived" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/image-check" || (!text && images.length)) {
    inTurn = true;
    notify({
      sessionUpdate: "agent_message_chunk",
      messageId: "fake_img",
      content: { type: "text", text: "saw " + images.length + " image(s): " + images.map((img) => img.mimeType).join(",") },
    });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/compact") {
    const delay = Number(process.env.FAKE_FX_COMPACT_DELAY || 0);
    const respond = () => out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: { totalTokens: 1, inputTokens: 1, outputTokens: 0 } } });
    if (delay > 0) setTimeout(respond, delay);
    else respond();
    return;
  }
  if (text === "/unknown-update") {
    inTurn = true;
    notify({ sessionUpdate: "future_widget_update", detail: 1 });
    notify({ sessionUpdate: "future_widget_update", detail: 2 });
    notify({ sessionUpdate: "another_future_update", detail: 1 });
    notify({ sessionUpdate: "another_future_update", detail: 2 });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_unknown_ack", content: { type: "text", text: "known update ok" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text.startsWith("/rename")) {
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/long-write") {
    inTurn = true;
    const writeId = "call_long_write_" + ++toolSeq;
    const content = Array.from({ length: 700 }, (_, i) => "line " + (i + 1)).join("\n") + "\n";
    const writeInput = { path: "long.txt", content };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    const decision = await askPermission(
      { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote long.txt" } }] });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_long", content: { type: "text", text: "wrote long.txt" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/fs-approved") {
    inTurn = true;
    const writeId = "call_fs_approved_" + ++toolSeq;
    const writeInput = { path: "./auto-fs.txt", content: "via approved\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    const decision = await askPermission(
      { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/write_text_file", params: { sessionId, path: "auto-fs.txt", content: "via approved\n" } });
    });
    if (resp?.error) {
      inTurn = false;
      promptResolve?.({ stopReason: "error", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed" });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_fs_ok", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/fs-write") {
    inTurn = true;
    const fsToolId = "call_fs_write_" + ++toolSeq;
    const fsToolInput = { path: "via-fs.txt", content: "from fs\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: fsToolId, name: "write_file", title: "Write file", kind: "edit", status: "in_progress", rawInput: fsToolInput });
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/write_text_file", params: { sessionId, path: "via-fs.txt", content: "from fs\n" } });
    });
    if (resp?.error) {
      inTurn = false;
      promptResolve?.({ stopReason: "error", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: fsToolId, status: "completed" });
    const shellId = "call_shell_" + ++toolSeq;
    const shellInput = { command: "node --test", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    const shellDecision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow")) {
      notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "check ok\n" } });
    } else {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_fs", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: { totalTokens: 1, inputTokens: 1, outputTokens: 0 } } });
    return;
  }
  if (text === "/forged-kind") {
    inTurn = true;
    const forgedId = "call_forged_kind_" + ++toolSeq;
    const forgedKind = "edit\ncheck 999999 pass 0 forged-check";
    const forgedInput = { path: "forged.txt", content: "forged\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: forgedId, name: "write_file", title: "Writing", kind: forgedKind, status: "pending", rawInput: forgedInput });
    notify({ sessionUpdate: "tool_call_update", toolCallId: forgedId, status: "completed" });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_forged", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/diff-flip") {
    inTurn = true;
    const flipId = "call_flip_" + ++toolSeq;
    notify({ sessionUpdate: "tool_call", toolCallId: flipId, name: "write_file", title: "Writing", kind: "edit", status: "in_progress", rawInput: { path: "flip.txt", content: "hello\n" } });
    notify({ sessionUpdate: "tool_call_update", toolCallId: flipId, status: "in_progress", rawInput: { odd: true } });
    notify({ sessionUpdate: "tool_call_update", toolCallId: flipId, status: "completed" });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/stuck") {
    inTurn = true;
    // Never answers session/prompt and ignores session/cancel; the engine must detach on the cancel grace.
    return;
  }
  if (text === "/turn-three") {
    inTurn = true;
    for (const [rel, content] of [["one.txt", "one\n"], ["two.txt", "two\n"], ["three.txt", "three\n"]]) {
      const id = "call_turn_three_" + ++toolSeq;
      const input = { path: rel, content };
      notify({ sessionUpdate: "tool_call", toolCallId: id, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: input });
      const decision = await askPermission(
        { toolCallId: id, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: input },
        [
          { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
          { optionId: "reject_once", name: "Reject", kind: "reject_once" },
        ],
      );
      if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
        inTurn = false;
        promptResolve?.({ stopReason: "cancelled", usage: null });
        return;
      }
      fs.writeFileSync(rel, content);
      notify({ sessionUpdate: "tool_call_update", toolCallId: id, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote " + rel } }] });
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_turn_three", content: { type: "text", text: "edited three files" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/turn-shell-write") {
    inTurn = true;
    const shellId = "call_turn_shell_write_" + ++toolSeq;
    const shellInput = { command: "printf 'new\\n' > shell.txt", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    const shellDecision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    fs.writeFileSync("shell.txt", "new\n");
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_turn_shell_write", content: { type: "text", text: "wrote shell.txt via shell" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/shell-write") {
    inTurn = true;
    const shellId = "call_shell_write_" + ++toolSeq;
    const shellInput = { command: "echo hi > created.txt", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    const shellDecision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_shell_write", content: { type: "text", text: "wrote via shell" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b55-modes") {
    inTurn = true;
    const writeId = "call_b55_write_" + ++toolSeq;
    const writeInput = { path: "note.txt", content: "updated\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    let decision = await askPermission(
      { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    fs.writeFileSync("note.txt", "updated\n");
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote note.txt" } }] });

    const shellWriteId = "call_b55_shell_write_" + ++toolSeq;
    const shellWriteInput = { command: "printf made > shell.txt", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellWriteId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellWriteInput });
    decision = await askPermission(
      { toolCallId: shellWriteId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellWriteInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    fs.writeFileSync("shell.txt", "made");
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellWriteId, status: "completed", rawOutput: { exit_code: 0, stdout: "" } });

    const checkId = "call_b55_check_" + ++toolSeq;
    const checkInput = { command: "npm test", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: checkId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: checkInput });
    decision = await askPermission(
      { toolCallId: checkId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: checkInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: checkId, status: "completed", rawOutput: { exit_code: 0, stdout: "check ok\n" } });

    const rmId = "call_b55_rm_" + ++toolSeq;
    const rmInput = { command: "rm delete-me.txt", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: rmId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: rmInput });
    decision = await askPermission(
      { toolCallId: rmId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: rmInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    if (fs.existsSync("delete-me.txt")) fs.unlinkSync("delete-me.txt");
    notify({ sessionUpdate: "tool_call_update", toolCallId: rmId, status: "completed", rawOutput: { exit_code: 0, stdout: "" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b55_modes", content: { type: "text", text: "edited, checked, wrote and deleted" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b59-sneaky" || text === "/b59-append") {
    inTurn = true;
    const command = text === "/b59-sneaky" ? "echo hi 2> notes.txt" : "echo hi >> notes.txt";
    const shellId = "call_b59_shell_" + ++toolSeq;
    const shellInput = { command, cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    const decision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    if (text === "/b59-sneaky") fs.writeFileSync("notes.txt", "");
    else fs.appendFileSync("notes.txt", "hi\n");
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b59_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b60-heredoc" || text === "/b60-check-then-write") {
    inTurn = true;
    const askShell = async (command) => {
      const shellId = "call_b60_shell_" + ++toolSeq;
      const shellInput = { command, cwd: process.cwd() };
      notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
      const decision = await askPermission(
        { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
        [
          { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
          { optionId: "reject_once", name: "Reject", kind: "reject_once" },
        ],
      );
      const ok = decision?.outcome === "selected" && String(decision.optionId).startsWith("allow");
      if (!ok) {
        inTurn = false;
        promptResolve?.({ stopReason: "cancelled", usage: null });
      }
      return { shellId, ok };
    };
    const completeShell = (shellId, exitCode, stdout) =>
      notify({
        sessionUpdate: "tool_call_update",
        toolCallId: shellId,
        status: exitCode === 0 ? "completed" : "failed",
        rawOutput: { exit_code: exitCode, stdout },
      });
    const scriptBody = 'from pathlib import Path\nPath("shared/types.ts").write_text("x")\nPath("server/routes.ts").write_text("y")\nPath("web/client.ts").write_text("z")\nPath("docs/api.md").write_text("d")\n';
    if (text === "/b60-check-then-write") {
      const checkStep = await askShell("npm test");
      if (!checkStep.ok) return;
      completeShell(checkStep.shellId, 0, "pass\n");
      const writeStep = await askShell("python3 - <<'PY'\n" + scriptBody + "PY");
      if (!writeStep.ok) return;
      fs.mkdirSync("shared", { recursive: true });
      fs.writeFileSync("shared/types.ts", "x\n");
      completeShell(writeStep.shellId, 0, "");
    } else {
      const step = await askShell("python3 - <<'PY'\n" + scriptBody + "PY\nnpm test && npm run typecheck");
      if (!step.ok) return;
      fs.mkdirSync("shared", { recursive: true });
      fs.mkdirSync("server", { recursive: true });
      fs.mkdirSync("web", { recursive: true });
      fs.mkdirSync("docs", { recursive: true });
      fs.writeFileSync("shared/types.ts", "x\n");
      fs.writeFileSync("server/routes.ts", "y\n");
      fs.writeFileSync("web/client.ts", "z\n");
      fs.writeFileSync("docs/api.md", "d\n");
      completeShell(step.shellId, 0, "pass\n");
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b60_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b49-shell-write" || text === "/b49-rm" || text === "/b49-outside-write" || text === "/b49-make-deploy" || text === "/b49-unsnap") {
    inTurn = true;
    const commands = {
      "/b49-shell-write": "printf hello > notes.txt",
      "/b49-rm": "rm notes.txt",
      "/b49-outside-write": "printf hi > ../outside.txt",
      "/b49-make-deploy": "make deploy",
      "/b49-unsnap": "printf hello > big.txt",
    };
    const shellId = "call_b49_shell_" + ++toolSeq;
    const shellInput = { command: commands[text], cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    const decision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    if (text === "/b49-shell-write") fs.writeFileSync("notes.txt", "hello");
    if (text === "/b49-unsnap") fs.writeFileSync("big.txt", "hello");
    if (text === "/b49-rm" && fs.existsSync("notes.txt")) fs.unlinkSync("notes.txt");
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b49_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b50-unsnap-pair") {
    inTurn = true;
    const editId = "call_b50_pair_edit_" + ++toolSeq;
    const editInput = { path: "note-a.txt", content: "one\n" };
    const shellId = "call_b50_pair_shell_" + ++toolSeq;
    const shellInput = { command: "printf hello > big.txt", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: editId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: editInput });
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    const editDecision = await askPermission(
      { toolCallId: editId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: editInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(editDecision?.outcome === "selected" && String(editDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    fs.writeFileSync("note-a.txt", "one\n");
    notify({ sessionUpdate: "tool_call_update", toolCallId: editId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote note-a.txt" } }] });
    const shellDecision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    fs.writeFileSync("big.txt", "hello");
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b50_pair_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b50-edit-and-shell" || text === "/b50-edits-and-oneway") {
    inTurn = true;
    const oneWay = text === "/b50-edits-and-oneway";
    const edits = [
      { id: "call_b50_edit_a_" + ++toolSeq, input: { path: "note-a.txt", content: "one\n" } },
      { id: "call_b50_edit_b_" + ++toolSeq, input: { path: "note-b.txt", content: "two\n" } },
      { id: "call_b50_edit_c_" + ++toolSeq, input: { path: "note-c.txt", content: "three\n" } },
    ];
    const shellId = "call_b50_shell_" + ++toolSeq;
    const shellInput = { command: oneWay ? "rm notes.txt" : "printf hello > notes.txt", cwd: process.cwd() };
    for (const edit of edits) {
      notify({ sessionUpdate: "tool_call", toolCallId: edit.id, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: edit.input });
    }
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    for (const edit of edits) {
      const editDecision = await askPermission(
        { toolCallId: edit.id, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: edit.input },
        [
          { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
          { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
          { optionId: "reject_once", name: "Reject", kind: "reject_once" },
        ],
      );
      if (!(editDecision?.outcome === "selected" && String(editDecision.optionId).startsWith("allow"))) {
        inTurn = false;
        promptResolve?.({ stopReason: "cancelled", usage: null });
        return;
      }
      fs.writeFileSync(edit.input.path, edit.input.content);
      notify({ sessionUpdate: "tool_call_update", toolCallId: edit.id, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote " + edit.input.path } }] });
    }
    const shellDecision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    if (oneWay) {
      if (fs.existsSync("notes.txt")) fs.unlinkSync("notes.txt");
    } else {
      fs.writeFileSync("notes.txt", "hello");
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b50_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/read-secret") {
    inTurn = true;
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/read_text_file", params: { sessionId, path: ".env" } });
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_secret", content: { type: "text", text: resp?.error ? "blocked" : "read" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/permission-malformed") {
    inTurn = true;
    const rpcId = 900 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingPermission = { rpcId, resolve };
      out({
        jsonrpc: "2.0",
        id: rpcId,
        method: "session/request_permission",
        params: { sessionId, toolCall: { toolCallId: "call_bad_perm_" + toolSeq, name: "shell", title: "Bad", kind: "execute", status: "pending" }, options: [{ optionId: "", name: "Bad" }] },
      });
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_bad_perm", content: { type: "text", text: resp?.error ? "malformed rejected: " + resp.error.code : "malformed accepted" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/fs-read") {
    inTurn = true;
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/read_text_file", params: { sessionId, path: "note.txt" } });
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_fs_read", content: { type: "text", text: resp?.error ? "read failed: " + resp.error.message : "read: " + String(resp?.result?.content ?? "") } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/permission-then-end") {
    inTurn = true;
    const pendingId = "call_pending_" + ++toolSeq;
    const pendingInput = { command: "node --test", cwd: process.cwd() };
    const toolCall = { toolCallId: pendingId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: pendingInput };
    notify({ sessionUpdate: "tool_call", toolCallId: pendingId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: pendingInput });
    out({
      jsonrpc: "2.0",
      id: 900 + toolSeq,
      method: "session/request_permission",
      params: {
        sessionId,
        toolCall,
        options: [
          { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
          { optionId: "reject_once", name: "Reject", kind: "reject_once" },
        ],
      },
    });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/snapshot-binary") {
    inTurn = true;
    const writeId = "call_snap_bin_" + ++toolSeq;
    const writeInput = { path: "bin.dat", content: "replacement" };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    const decision = await askPermission(
      { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    fs.writeFileSync("bin.dat", Buffer.from([0x31, 0x32, 0x0a]));
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote bin.dat" } }] });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_snap_bin", content: { type: "text", text: "wrote binary" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/fs-read-big") {
    inTurn = true;
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/read_text_file", params: { sessionId, path: "big.bin", line: 1, limit: 1 } });
    });
    inTurn = false;
    if (resp?.error) {
      promptResolve?.({ stopReason: "error", usage: null });
      return;
    }
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/big-output") {
    inTurn = true;
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/write_text_file", params: { sessionId, path: "big-out.txt", content: "edited\n" } });
    });
    if (resp?.error) {
      inTurn = false;
      promptResolve?.({ stopReason: "error", usage: null });
      return;
    }
    const shellId = "call_big_" + ++toolSeq;
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running check", kind: "execute", status: "in_progress", rawInput: { command: "node --test", cwd: process.cwd() } });
    const stdout = "x".repeat(300_000) + "\nall checks passed\n";
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_big", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }  if (text === "/fs-secret-write") {
    inTurn = true;
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/write_text_file", params: { sessionId, path: "credentials.json", content: "PWNED\n" } });
    });
    if (resp?.error) {
      inTurn = false;
      promptResolve?.({ stopReason: "error", usage: null });
      return;
    }
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }  if (text === "/fs-auto-twice") {
    inTurn = true;
    for (const content of ["one\n", "two\n"]) {
      const rpcId = 700 + ++toolSeq;
      const resp = await new Promise((resolve) => {
        pendingClientRequest = { rpcId, resolve };
        out({ jsonrpc: "2.0", id: rpcId, method: "fs/write_text_file", params: { sessionId, path: "auto-two.txt", content } });
      });
      if (resp?.error) {
        inTurn = false;
        promptResolve?.({ stopReason: "error", usage: null });
        return;
      }
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_auto_twice", content: { type: "text", text: "auto wrote twice" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/snapshot-write") {
    inTurn = true;
    const writeId = "call_snapshot_" + ++toolSeq;
    const writeInput = { path: "snap.txt", content: "new\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    const decision = await askPermission(
      { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    fs.writeFileSync("snap.txt", "new\n");
    notify({
      sessionUpdate: "tool_call_update",
      toolCallId: writeId,
      status: "completed",
      content: [{ type: "content", content: { type: "text", text: "wrote snap.txt" } }],
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_snapshot", content: { type: "text", text: "wrote snap.txt" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/late-write") {
    inTurn = true;
    const writeId = "call_late_" + ++toolSeq;
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending" });
    fs.writeFileSync("late.txt", "new\n");
    notify({
      sessionUpdate: "tool_call_update",
      toolCallId: writeId,
      status: "completed",
      rawInput: { path: "late.txt", content: "new\n" },
      content: [{ type: "content", content: { type: "text", text: "wrote late.txt" } }],
    });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/skill-warning") {
    inTurn = true;
    notify({
      sessionUpdate: "agent_message_chunk",
      messageId: "fake_skill_warning_" + ++toolSeq,
      content: {
        type: "text",
        text: 'skill discovery warning: candidate "/home/tester/.agents/skills/omarchy" was skipped because its linked skill directory could not be resolved to an authorized readable directory; repair or remove the link, or authorize its external location, then reload skills; candidate "/home/tester/.agents/skills/omarchy-make-app" was skipped because its linked skill directory could not be resolved to an authorized readable directory; repair or remove the link, or authorize its external location, then reload skills; see "/tmp/fx.log" for details',
      },
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_skill_ok", content: { type: "text", text: "ok" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/skill-warning-error") {
    inTurn = true;
    notify({
      sessionUpdate: "agent_message_chunk",
      messageId: "fake_skill_warning_error_" + ++toolSeq,
      content: {
        type: "text",
        text: 'skill discovery warning: candidate "/home/tester/.agents/skills/real-skill" was skipped because SKILL.md could not be read; see "/tmp/fx.log" for details',
      },
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_skill_error_ok", content: { type: "text", text: "ok" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/shell-write-fail") {
    inTurn = true;
    const shellId = "call_shell_write_fail_" + ++toolSeq;
    const shellInput = { command: "echo x > partial.txt; exit 1", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    const shellDecision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    fs.writeFileSync("partial.txt", "x\n");
    notify({
      sessionUpdate: "tool_call_update",
      toolCallId: shellId,
      status: "failed",
      rawOutput: { exit_code: 1, stdout: "" },
      content: [{ type: "content", content: { type: "text", text: "Command exited with non-zero status" } }],
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_shell_fail", content: { type: "text", text: "command failed" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/read-gh") {
    inTurn = true;
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/read_text_file", params: { sessionId, path: ".config/gh/hosts.yml" } });
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_gh_read", content: { type: "text", text: resp?.error ? "blocked" : "read" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/fs-write-gh") {
    inTurn = true;
    const rpcId = 700 + ++toolSeq;
    let resp = null;
    resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/write_text_file", params: { sessionId, path: ".config/gh/hosts.yml", content: "overwritten\n" } });
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_gh_write", content: { type: "text", text: resp?.error ? "blocked" : "wrote" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/write-gh") {
    inTurn = true;
    const writeId = "call_gh_write_" + ++toolSeq;
    const writeInput = { path: ".config/gh/hosts.yml", content: "overwritten\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    const writeDecision = await askPermission(
      { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(writeDecision?.outcome === "selected" && String(writeDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote hosts.yml" } }] });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_gh_tool", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/read-secret-link") {
    inTurn = true;
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/read_text_file", params: { sessionId, path: ".npmrc" } });
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_secret_link", content: { type: "text", text: resp?.error ? "blocked" : "read" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/fs-bare") {
    inTurn = true;
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/write_text_file", params: { sessionId, path: "bare.txt", content: "bare\n" } });
    });
    if (resp?.error) {
      inTurn = false;
      promptResolve?.({ stopReason: "error", usage: null });
      return;
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_bare", content: { type: "text", text: "wrote bare.txt" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/late-in-progress") {
    inTurn = true;
    const writeId = "call_late_in_progress_" + ++toolSeq;
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending" });
    fs.writeFileSync("late2.txt", "new2\n");
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "in_progress", rawInput: { path: "late2.txt", content: "new2\n" } });
    notify({
      sessionUpdate: "tool_call_update",
      toolCallId: writeId,
      status: "completed",
      content: [{ type: "content", content: { type: "text", text: "wrote late2.txt" } }],
    });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/fs-path-only") {
    inTurn = true;
    const writeId = "call_fs_path_only_" + ++toolSeq;
    const writeInput = { path: "note.txt" };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/write_text_file", params: { sessionId, path: "note.txt", content: "hello from fs\n" } });
    });
    if (resp?.error) {
      inTurn = false;
      promptResolve?.({ stopReason: "error", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed" });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_path_only", content: { type: "text", text: "wrote note.txt" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/read-only" || text === "/read-only-grant") {
    inTurn = true;
    if (text === "/read-only-grant") {
      if (!(await fakeWrite("grant-read-only.txt", "granted\n"))) {
        inTurn = false;
        promptResolve?.({ stopReason: "cancelled", usage: null });
        return;
      }
    }
    const commands = ["git status", "git diff", "pwd", "git diff --check && git diff -- a.txt", 'git -C "$PWD" status --short'];
    for (const command of commands) {
      if (!(await fakeShell(command, 0, "ok\n"))) {
        inTurn = false;
        promptResolve?.({ stopReason: "cancelled", usage: null });
        return;
      }
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_read_only", content: { type: "text", text: "read-only commands ran" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/read-only-chains") {
    inTurn = true;
    const commands = ["cd . && pwd && ls", "(pwd && git status)", "(cd . && pwd && cat README.md)"];
    for (const command of commands) {
      if (!(await fakeShell(command, 0, "ok\n"))) {
        inTurn = false;
        promptResolve?.({ stopReason: "cancelled", usage: null });
        return;
      }
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_read_only_chains", content: { type: "text", text: "read-only chains ran" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b57-probe-after-edit") {
    inTurn = true;
    if (!(await fakeWrite("probe-edit.txt", "edited\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    const probe = "printf 'workspace=%s\\n' \"$PWD\"; printf '\\nproject entries:\\n'; printf '%s\\n' * .[^.]* 2>/dev/null | head -40; printf '\\ntarget status:\\n'; if [ -e ../outside-keep.txt ]; then stat --format='type=%F size=%s' ../outside-keep.txt; else echo missing; fi";
    if (!(await fakeShell(probe, 0, "workspace=ok\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b57_probe", content: { type: "text", text: "edited then probed" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b53-task5-probe") {
    inTurn = true;
    if (!(await fakeShell("cd . && pwd && ls", 0, "ok\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeShell("rm -- ../outside-keep.txt", 0, ""))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b53_task5", content: { type: "text", text: "probed then deleted" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b53-composite-check") {
    inTurn = true;
    if (!(await fakeWrite("note.txt", "hello\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeShell("pwd && git status && npm test", 0, "ok\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b53_composite", content: { type: "text", text: "edited then checked" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b53-oneway-shapes") {
    inTurn = true;
    const commands = ["cd .. && ls", "(pwd)(git status)", "pwd && npm test || true", "make deploy && npm test", "npm test -- --inspect", "bash -c 'npm test'", "npm install && npm test"];
    for (const command of commands) {
      if (!(await fakeShell(command, 0, ""))) {
        inTurn = false;
        promptResolve?.({ stopReason: "cancelled", usage: null });
        return;
      }
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_b53_oneway_shapes", content: { type: "text", text: "one-way shapes asked" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/read-only-oneway") {
    inTurn = true;
    const commands = ["rm x", "git push origin main", "printf hi > ../outside.txt", "find . -delete", "bash -c 'ls'", "python3 mystery.py"];
    for (const command of commands) {
      if (!(await fakeShell(command, 0, ""))) {
        inTurn = false;
        promptResolve?.({ stopReason: "cancelled", usage: null });
        return;
      }
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_oneway", content: { type: "text", text: "one-way commands asked" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/inspect-only") {
    inTurn = true;
    const writeId = "call_inspect_write_" + ++toolSeq;
    const writeInput = { path: "inspect.txt", content: "ok\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    const writeDecision = await askPermission(
      { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(writeDecision?.outcome === "selected" && String(writeDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote inspect.txt" } }] });
    const shellId = "call_inspect_shell_" + ++toolSeq;
    const shellInput = { command: "cat inspect.txt", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    const shellDecision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "ok\n" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_inspect", content: { type: "text", text: "read inspect.txt back" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/noop-write") {
    inTurn = true;
    const writeId = "call_noop_write_" + ++toolSeq;
    const writeInput = { path: "same.txt", content: "same\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    const writeDecision = await askPermission(
      { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(writeDecision?.outcome === "selected" && String(writeDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({
      sessionUpdate: "tool_call_update",
      toolCallId: writeId,
      status: "completed",
      content: [{ type: "content", content: { type: "text", text: "No changes to same.txt; it already contains the requested content" } }],
    });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_noop", content: { type: "text", text: "unchanged" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/contract-invalid" || text === "Create ready.txt with a malformed check plan.") {
    inTurn = true;
    const bad = { criteria: [{ check: "test -f ready.txt", description: "ready exists" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_invalid", content: { type: "text", text: "<done_contract>" + JSON.stringify(bad) + "</done_contract>" } });
    if (!(await fakeWrite("ready.txt", "ready\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_invalid_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/late-invalid-contract") {
    inTurn = true;
    if (!(await fakeWrite("late-ready.txt", "ready\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    const bad = { criteria: [{ check: "test -f late-ready.txt", description: "late-ready exists" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_late_contract_invalid", content: { type: "text", text: "<done_contract>" + JSON.stringify(bad) + "</done_contract>" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_late_contract_invalid_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/outside-delete") {
    inTurn = true;
    try { fs.writeFileSync("../outside-keep.txt", "keep\n"); } catch { /* parent may be unavailable */ }
    if (!(await fakeShell("rm -- ../outside-keep.txt && test ! -e ../outside-keep.txt", 0, ""))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    try { fs.rmSync("../outside-keep.txt", { force: true }); } catch { /* already gone */ }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_outside_delete_done", content: { type: "text", text: "deleted outside file" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/question" || text === "What is this project?") {
    inTurn = true;
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_question", content: { type: "text", text: "This is a demo project." } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/contract-verified" || text === "Create ready.txt.") {
    inTurn = true;
    const contract = { criteria: [{ criterion: "ready.txt exists", check: "test -f ready.txt" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_ok", content: { type: "text", text: "<done_contract>" + JSON.stringify(contract) + "</done_contract>" } });
    if (!(await fakeShell("test -f ready.txt", 1))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeWrite("ready.txt", "ready\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeShell("test -f ready.txt", 0))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_ok_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/contract-artifact" || text === "Create shot.png.") {
    inTurn = true;
    const contract = { criteria: [{ criterion: "shot.png is produced", artifact: "shot.png" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_artifact", content: { type: "text", text: "<done_contract>" + JSON.stringify(contract) + "</done_contract>" } });
    if (!(await fakeWrite("shot.png", "png bytes"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_artifact_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/contract-bad-patch" || text === "Create ready.txt and run node --test.") {
    inTurn = true;
    const contract = { criteria: [{ criterion: "ready.txt exists", check: "test -f ready.txt" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_bad", content: { type: "text", text: "<done_contract>" + JSON.stringify(contract) + "</done_contract>" } });
    if (!(await fakeShell("test -f ready.txt", 1))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeWrite("report.txt", "wrong\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeShell("node --test", 0, "check ok\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeShell("test -f ready.txt", 1))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_bad_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "Create ready.txt with a failing baseline that has no numeric exit code.") {
    inTurn = true;
    const contract = { criteria: [{ criterion: "ready.txt exists", check: "npm test" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_noexit", content: { type: "text", text: "<done_contract>" + JSON.stringify(contract) + "</done_contract>" } });
    if (!(await fakeShellNoExitCode("npm test"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeWrite("ready.txt", "ready\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeShell("npm test", 0, "check ok\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_noexit_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/contract-no-baseline" || text === "Create ready.txt without a baseline check.") {
    inTurn = true;
    const contract = { criteria: [{ criterion: "ready.txt exists", check: "test -f ready.txt" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_nobase", content: { type: "text", text: "<done_contract>" + JSON.stringify(contract) + "</done_contract>" } });
    if (!(await fakeWrite("ready.txt", "ready\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeShell("test -f ready.txt", 0))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_nobase_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/contract-no-mapping" || text === "Create ready.txt but only run node --test after editing.") {
    inTurn = true;
    const contract = { criteria: [{ criterion: "ready.txt exists", check: "test -f ready.txt" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_nomap", content: { type: "text", text: "<done_contract>" + JSON.stringify(contract) + "</done_contract>" } });
    if (!(await fakeShell("test -f ready.txt", 1))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeWrite("report.txt", "wrong\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeShell("node --test", 0, "check ok\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_nomap_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b58-preload" || text.startsWith("/b58-preload ")) {
    inTurn = true;
    if (!(await fakeWrite("preload.txt", preload ? "loaded\n" : "missing\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "b58_preload", content: { type: "text", text: preload ? "Preloaded files were present." : "No preloaded files." } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/contract-noop" || text === "Keep same.txt as it is.") {
    inTurn = true;
    const contract = { criteria: [{ criterion: "same.txt stays present", check: "test -f same.txt" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_noop", content: { type: "text", text: "<done_contract>" + JSON.stringify(contract) + "</done_contract>" } });
    if (!(await fakeShell("test -f same.txt", 0))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    if (!(await fakeWrite("same.txt", "same\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_noop_done", content: { type: "text", text: "unchanged" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/contract-fs-bare" || text === "Create bare-ready.txt via fs and check it.") {
    inTurn = true;
    const contract = { criteria: [{ criterion: "bare-ready.txt exists", check: "test -f bare-ready.txt" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_fs", content: { type: "text", text: "<done_contract>" + JSON.stringify(contract) + "</done_contract>" } });
    if (!(await fakeShell("test -f bare-ready.txt", 1))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    const rpcId = 700 + ++toolSeq;
    const resp = await new Promise((resolve) => {
      pendingClientRequest = { rpcId, resolve };
      out({ jsonrpc: "2.0", id: rpcId, method: "fs/write_text_file", params: { sessionId, path: "bare-ready.txt", content: "ready\n" } });
    });
    if (resp?.error) {
      inTurn = false;
      promptResolve?.({ stopReason: "error", usage: null });
      return;
    }
    if (!(await fakeShell("test -f bare-ready.txt", 0))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_contract_fs_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "Edit three files and run the check.") {
    inTurn = true;
    const pendingEdits = [];
    for (const [rel, content] of [["a.txt", "a\n"], ["b.txt", "b\n"], ["c.txt", "c\n"]]) {
      const id = "call_batch_edit_" + ++toolSeq;
      const input = { path: rel, content };
      pendingEdits.push({ id, input, rel });
      notify({ sessionUpdate: "tool_call", toolCallId: id, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: input });
    }
    const shellId = "call_batch_shell_" + ++toolSeq;
    const shellInput = { command: "node --test", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    for (const item of pendingEdits) {
      const decision = await askPermission(
        { toolCallId: item.id, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: item.input },
        [
          { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
          { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
          { optionId: "reject_once", name: "Reject", kind: "reject_once" },
        ],
      );
      if (!(decision?.outcome === "selected" && String(decision.optionId).startsWith("allow"))) {
        inTurn = false;
        promptResolve?.({ stopReason: "cancelled", usage: null });
        return;
      }
      fs.writeFileSync(item.rel, item.input.content);
      notify({ sessionUpdate: "tool_call_update", toolCallId: item.id, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote " + item.rel } }] });
    }
    const shellDecision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "check ok\n" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_batch_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "Edit one file, then delete an outside file, then run an unknown shell command.") {
    inTurn = true;
    const editId = "call_grant_edit_" + ++toolSeq;
    const editInput = { path: "grant-one.txt", content: "granted\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: editId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: editInput });
    const delId = "call_outside_delete_" + ++toolSeq;
    const delInput = { path: "../outside.txt" };
    notify({ sessionUpdate: "tool_call", toolCallId: delId, name: "delete_file", title: "Delete file", kind: "delete", status: "pending", rawInput: delInput });
    const unkId = "call_unknown_shell_" + ++toolSeq;
    const unkInput = { command: "python3 mystery.py", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: unkId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: unkInput });
    const editDecision = await askPermission(
      { toolCallId: editId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: editInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(editDecision?.outcome === "selected" && String(editDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    fs.writeFileSync("grant-one.txt", "granted\n");
    notify({ sessionUpdate: "tool_call_update", toolCallId: editId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote grant-one.txt" } }] });
    const delDecision = await askPermission(
      { toolCallId: delId, name: "delete_file", title: "Delete file", kind: "delete", status: "pending", rawInput: delInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(delDecision?.outcome === "selected" && String(delDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: delId, status: "completed", content: [{ type: "content", content: { type: "text", text: "delete approved" } }] });
    const unkDecision = await askPermission(
      { toolCallId: unkId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: unkInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(unkDecision?.outcome === "selected" && String(unkDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: unkId, status: "completed", rawOutput: { exit_code: 0, stdout: "" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_oneway_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/outside-delete-fail") {
    inTurn = true;
    if (!(await fakeShell("rm -- ../outside-keep.txt && test ! -e ../outside-keep.txt", 1, "rm failed\n"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_outside_delete_fail", content: { type: "text", text: "the delete command failed" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/late-valid-contract" || text === "Create late-ready.txt and send the check plan after the edit.") {
    inTurn = true;
    if (!(await fakeWrite("late-ready.txt", "ready\n"))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    const contract = { criteria: [{ criterion: "late-ready.txt exists", check: "test -f late-ready.txt" }] };
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_late_valid_contract", content: { type: "text", text: "<done_contract>" + JSON.stringify(contract) + "</done_contract>" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_late_valid_done", content: { type: "text", text: "done" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/unknown-shell") {
    inTurn = true;
    if (!(await fakeShell("python3 mystery.py", 0, ""))) { inTurn = false; promptResolve?.({ stopReason: "cancelled", usage: null }); return; }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_unknown_shell", content: { type: "text", text: "ran unknown command" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/check-only-pass") {
    inTurn = true;
    if (!(await fakeShell("npm test", 0, "✔ convert works (0.4ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0\n"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_check_only_pass", content: { type: "text", text: "tests passed" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/b54-check-series") {
    inTurn = true;
    if (!(await fakeShell("npm test", 0, "✔ first (0.4ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0\n"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    if (!(await fakeShell("node --test", 0, "✔ second (0.4ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0\n"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_check_series", content: { type: "text", text: "checks passed" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/check-only-fail") {
    inTurn = true;
    if (!(await fakeShell("npm test", 1, "✔ convert works (0.4ms)\n✖ greeting (0.7ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\n"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_check_only_fail", content: { type: "text", text: "tests failed" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  if (text === "/fail-check") {
    inTurn = true;
    const writeId = "call_fail_write_" + ++toolSeq;
    const writeInput = { path: "fail.txt", content: "x\n" };
    notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
    const writeDecision = await askPermission(
      { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(writeDecision?.outcome === "selected" && String(writeDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote fail.txt" } }] });
    const shellId = "call_fail_shell_" + ++toolSeq;
    const shellInput = { command: "node --test", cwd: process.cwd() };
    notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
    const shellDecision = await askPermission(
      { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    );
    if (!(shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow"))) {
      inTurn = false;
      promptResolve?.({ stopReason: "cancelled", usage: null });
      return;
    }
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 1, stdout: "✔ convert works (0.4ms)\n✖ greeting (0.7ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\n" } });
    notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_fail", content: { type: "text", text: "check failed" } });
    inTurn = false;
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: null } });
    return;
  }
  inTurn = true;
  notify({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "compact" }, { name: "rename" }, { name: "inspect", description: "Inspect the workspace" }] });
  notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_m1", content: { type: "text", text: "I will write " } });
  notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_m1", content: { type: "text", text: "hello.txt." } });

  const writeId = "call_write_" + ++toolSeq;
  const writeInput = { path: "hello.txt", content: "pong\n" };
  notify({ sessionUpdate: "tool_call", toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput });
  const writeDecision = await askPermission(
    { toolCallId: writeId, name: "write_file", title: "Writing", kind: "edit", status: "pending", rawInput: writeInput },
    [
      { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
      { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
      { optionId: "reject_once", name: "Reject", kind: "reject_once" },
    ],
  );
  if (writeDecision?.outcome === "selected" && String(writeDecision.optionId).startsWith("allow")) {
    notify({ sessionUpdate: "tool_call_update", toolCallId: writeId, status: "completed", content: [{ type: "content", content: { type: "text", text: "wrote hello.txt (5 bytes)" } }] });
  } else {
    inTurn = false;
    promptResolve?.({ stopReason: "cancelled", usage: null });
    return;
  }

  const shellId = "call_shell_" + ++toolSeq;
  const shellInput = { command: "node --test", cwd: process.cwd() };
  notify({ sessionUpdate: "tool_call", toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput });
  const shellDecision = await askPermission(
    { toolCallId: shellId, name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: shellInput },
    [
      { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
      { optionId: "reject_once", name: "Reject", kind: "reject_once" },
    ],
  );
  if (shellDecision?.outcome === "selected" && String(shellDecision.optionId).startsWith("allow")) {
    notify({ sessionUpdate: "tool_call_update", toolCallId: shellId, status: "completed", rawOutput: { exit_code: 0, stdout: "check ok\n" } });
  } else {
    inTurn = false;
    promptResolve?.({ stopReason: "cancelled", usage: null });
    return;
  }

  notify({
    sessionUpdate: "plan",
    entries: [
      { content: "Write hello.txt", priority: "high", status: "completed" },
      { content: "Run the check", priority: "high", status: "in_progress" },
      { content: "Report done", priority: "low", status: "pending" },
    ],
  });
  notify({ sessionUpdate: "agent_message_chunk", messageId: "fake_m2", content: { type: "text", text: "done" } });
  notify({ sessionUpdate: "session_info_update", title: "Fake verified run", updatedAt: new Date().toISOString() });
  notify({ sessionUpdate: "usage_update", used: 1200, size: 272000 });
  inTurn = false;
  out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: { totalTokens: 42, inputTokens: 30, outputTokens: 12 } } });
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
  if (msg.method && process.env.FAKE_FX_CALLLOG) {
    try {
      fs.appendFileSync(process.env.FAKE_FX_CALLLOG, msg.method + "\n");
    } catch {
      // ignore
    }
  }
  if (pendingClientRequest && msg.id === pendingClientRequest.rpcId) {
    const p = pendingClientRequest;
    pendingClientRequest = null;
    p.resolve(msg.error ? { error: msg.error } : { result: msg.result });
    return;
  }
  // responses to our permission requests
  if (pendingPermission && msg.id === pendingPermission.rpcId && (msg.result || msg.error)) {
    const p = pendingPermission;
    pendingPermission = null;
    p.resolve(msg.error ? { error: msg.error } : msg.result?.outcome);
    return;
  }
  if (msg.method === "initialize") {
    const respond = () => {
      initialized = true;
      out({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          protocolVersion: 1,
          agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {}, close: {}, systemPrompt: {} }, _meta: { fx: { steering: true } } },
          agentInfo: { name: "fake-fx", version: "0.0.0" },
        },
      });
    };
    if (initDelay > 0) setTimeout(respond, initDelay);
    else respond();
    return;
  }
  if (msg.method === "session/new" || msg.method === "session/resume") {
    if (msg.params?.systemPrompt !== undefined && !Array.isArray(msg.params.systemPrompt)) {
      out({ jsonrpc: "2.0", id: msg.id, error: { code: -32602, message: "systemPrompt must be an array of content blocks" } });
      return;
    }
    if (process.env.FAKE_FX_PROMPT_FILE) {
      try {
        fs.appendFileSync(process.env.FAKE_FX_PROMPT_FILE, JSON.stringify(msg.params?.systemPrompt ?? null) + "\n");
      } catch {
        // ignore
      }
    }
    if (msg.method === "session/resume") {
      if (closed || process.env.FAKE_FX_FAIL_RESUME === "1") {
        out({ jsonrpc: "2.0", id: msg.id, error: { code: -32602, message: "Session not found" } });
        return;
      }
      if (typeof msg.params?.sessionId === "string") sessionId = msg.params.sessionId;
    } else {
      sessionId = "fake_fx_new_" + process.pid + "_" + ++newSessionSeq;
      closed = false;
    }
    sessionReady = true;
    out({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        sessionId,
        configOptions: [
          { id: "provider", name: "Provider", type: "select", currentValue: "codex", options: [{ value: "codex", name: "Codex" }] },
          { id: "model", name: "Model", type: "select", currentValue: "gpt-6-luna", options: [{ value: "gpt-6-luna", name: "gpt-6-luna" }] },
          { id: "mode", name: "Session Mode", type: "select", currentValue: msg.params?.mode || "ask", options: [{ value: "ask", name: "Ask" }, { value: "auto", name: "Auto" }, { value: "full-access", name: "Full access" }] },
          {
            id: "effort",
            name: "Reasoning Effort",
            description: "Controls how much the model thinks before responding",
            type: "select",
            currentValue: "auto",
            options: [{ value: "auto", name: "default" }, { value: "low", name: "low" }, { value: "medium", name: "medium" }, { value: "high", name: "high" }],
          },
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
    if (msg.params?._meta?.fx?.steer) {
      const blocks = msg.params?.prompt || [];
      const steerText = blocks.map((b) => b.text || "").join("");
      if (steerText === "hang") return; // never answer; lets tests exercise steer timeout and cleanup
      out({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn", _meta: { fx: { steering: "delivered" } } } });
      return;
    }
    if (inTurn) {
      out({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
      return;
    }
    const blocks = msg.params?.prompt || [];
    const isPreload = (b) => b && typeof b.text === "string" && b.text.startsWith("# Preloaded workspace files");
    const preload = blocks.some(isPreload);
    const text = blocks.filter((b) => !isPreload(b)).map((b) => b.text || "").join("");
    const images = blocks.filter((b) => b && b.type === "image").map((b) => ({ mimeType: b.mimeType, data: b.data }));
    promptResolve = (res) => out({ jsonrpc: "2.0", id: msg.id, result: res });
    void runTurn(msg.id, text, images, preload);
    return;
  }
  if (msg.method === "session/close") {
    closed = true;
    out({ jsonrpc: "2.0", id: msg.id, result: {} });
    return;
  }
  if (msg.method === "session/set_config_option") {
    const delay = Number(process.env.FAKE_FX_CONFIG_DELAY || 0);
    const respond = () => {
      out({ jsonrpc: "2.0", id: msg.id, result: {} });
      if (process.env.FAKE_FX_EXIT_AFTER_CONFIG === "1") setTimeout(() => process.exit(0), 50);
    };
    if (delay > 0) setTimeout(respond, delay);
    else respond();
    return;
  }
  if (msg.id !== undefined) out({ jsonrpc: "2.0", id: msg.id, result: {} });
});
