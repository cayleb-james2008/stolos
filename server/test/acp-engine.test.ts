// Tests for universal ACP v1 engine, stream/effort normalization, quota parsing, free fallback & Claude scout tools.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { isOpencodeFreeId, parseOpencodeModelLines } from "../src/acp/adapters.ts";
import { AcpEngine } from "../src/acp/engine.ts";
import { mergeQuotaMeters, normalizeAcpQuota } from "../src/acp/quota.ts";
import {
  formatBracketedModel,
  normalizeConfigOptions,
  normalizeUpdate,
  parseEffortSuffix,
  supportsHttpMcp,
} from "../src/acp/stream-map.ts";
import { fillFolder, folderOf } from "../src/claude/folder.ts";
import type { Connections } from "../src/connections.ts";
import { isFreeModel } from "../src/model-catalog.ts";
import { freeCandidates } from "../src/run/fallback.ts";
import { engineOf } from "../src/run/launch.ts";
import type { Store } from "../src/store.ts";
import type { SessionRec } from "../src/types.ts";

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-acp-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("parseEffortSuffix, formatBracketedModel & normalizeConfigOptions handle codex-acp bracketed models", () => {
  assert.deepEqual(parseEffortSuffix("gpt-6-luna[xhigh]"), { model: "gpt-6-luna", effort: "xhigh" });
  assert.deepEqual(parseEffortSuffix("gpt-6-luna"), { model: "gpt-6-luna" });
  assert.equal(formatBracketedModel("gpt-6-luna[low]", "high"), "gpt-6-luna[high]");
  assert.equal(formatBracketedModel("gpt-6-luna", "default"), "gpt-6-luna");

  const opts = normalizeConfigOptions(
    [{ id: "model", name: "Model", type: "select", currentValue: "gpt-6-luna", options: [{ value: "gpt-6-luna", name: "GPT-6 Luna" }] }],
    {
      currentModelId: "gpt-6-luna[high]",
      availableModels: [
        { modelId: "gpt-6-luna[low]" },
        { modelId: "gpt-6-luna[medium]" },
        { modelId: "gpt-6-luna[high]" },
        { modelId: "gpt-6-luna[xhigh]" },
        { modelId: "gpt-5.6-luna[low]" },
      ],
    },
  );
  const effort = opts.find((o) => o.id === "effort");
  assert.ok(effort, "synthesizes effort configOption from codex availableModels");
  assert.equal(effort.currentValue, "high");
  assert.deepEqual(effort.options?.map((o) => o.value), ["low", "medium", "high", "xhigh"]);
});

test("supportsHttpMcp and normalizeUpdate handle pi-acp http:false and opencode child updates", () => {
  assert.equal(supportsHttpMcp({ mcpCapabilities: { http: false, sse: false } }), false);
  assert.equal(supportsHttpMcp({ mcpCapabilities: { http: true } }), true);
  assert.equal(supportsHttpMcp({}), true);

  const mapped = normalizeUpdate("opencode", {
    sessionUpdate: "child_session_update",
    agent: "verifier",
    update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ok" } },
  });
  assert.equal(mapped.sessionUpdate, "helper_update");
  assert.equal(mapped.helper, "verifier");
});

test("normalizeAcpQuota and mergeQuotaMeters parse codex 30d pool and merge with Claude 5h/7d", () => {
  const codexQuota = normalizeAcpQuota({
    pools: [
      { poolId: "codex", state: "available", meters: [{ meterId: "primary", label: "30d limit", usedPercent: 61, resetsAt: "2027-01-17T23:27:52.000Z" }] },
      { poolId: "credits", label: "Credits", state: "exhausted", meters: [] },
    ],
  });
  assert.deepEqual(codexQuota, [{ label: "30d limit", percent: 61, resetsAt: "2027-01-17T23:27:52.000Z" }]);

  const merged = mergeQuotaMeters(
    [{ label: "5 hours", percent: 22, resetsAt: "2026-12-27T18:00:00Z" }, { label: "This week", percent: 99, resetsAt: "2027-01-01T00:00:00Z" }],
    [{ label: "this week", percent: 50, resetsAt: "ignored" }, { label: "30d limit", percent: 61, resetsAt: "2027-01-17T23:27:52.000Z" }],
  );
  assert.deepEqual(merged.map((m) => [m.label, m.percent]), [["5 hours", 22], ["This week", 99], ["30d limit", 61]]);
});

test("isFreeModel & freeCandidates include opencode/*-free and never fall back to paid plans", async () => {
  assert.equal(isOpencodeFreeId("opencode/deepseek-v4.1-flash-free"), true);
  assert.equal(isOpencodeFreeId("nvidia/minimaxai/minimax-m3.1-flash"), true);
  assert.equal(isOpencodeFreeId("qwen4-local/qwen4-35b"), true);
  assert.equal(isOpencodeFreeId("google-ai-plan/gemini-4-neon"), false);
  assert.equal(isOpencodeFreeId("claude-agent/sonnet"), false);

  assert.equal(isFreeModel("opencode", { id: "opencode/deepseek-v4.1-flash-free", free: true }), true);
  assert.equal(isFreeModel("opencode", { id: "google-ai-plan/gemini-4-neon", free: true }), false);
  assert.equal(isFreeModel("codex", { id: "gpt-6-luna", free: true }), false);
  assert.equal(isFreeModel("google", { id: "gemini-4-neon", free: true }), false);

  const parsed = parseOpencodeModelLines([
    "google-ai-plan/gemini-4-neon",
    "opencode/deepseek-v4.1-flash-free",
    "opencode/hy4-flash-free",
    "claude-agent/sonnet",
  ].join("\n"));
  assert.equal(parsed[0]!.id, "google-ai-plan/gemini-4-neon");
  assert.equal(parsed[0]!.free, false);
  assert.equal(parsed.find((m) => m.id === "opencode/deepseek-v4.1-flash-free")?.free, true);

  const fakeStore = { state: { sessions: [] } } as unknown as Store;
  const fakeConns = {
    list: async () => [
      { id: "claude", name: "Claude", state: "ready", models: [{ id: "sonnet", name: "Sonnet", free: false, efforts: [], context: null, pictures: true }] },
      { id: "codex", name: "Codex", state: "ready", models: [{ id: "gpt-6-luna", name: "GPT-6 Luna", free: false, efforts: [], context: null, pictures: true }] },
      {
        id: "opencode", name: "OpenCode", state: "ready",
        models: [
          { id: "google-ai-plan/gemini-4-neon", name: "Gemini 4 Neon", free: false, efforts: [], context: null, pictures: true },
          { id: "opencode/deepseek-v4.1-flash-free", name: "DeepSeek Free", free: true, efforts: [], context: null, pictures: true },
        ],
      },
    ],
  } as unknown as Connections;
  const cands = await freeCandidates(fakeStore, fakeConns, "claude", new Set());
  assert.deepEqual(cands.map((c) => `${c.connection}/${c.model}`), ["opencode/opencode/deepseek-v4.1-flash-free"]);
});

test("engineOf routes connections and explicit engine overrides cleanly", () => {
  const base = { id: "s1", projectId: "p1", fxSessionId: null, title: "t", createdAt: 0, updatedAt: 0, status: "idle", turns: 0 } as SessionRec;
  assert.equal(engineOf({ ...base, connection: "opencode" }), "opencode");
  assert.equal(engineOf({ ...base, connection: "codex" }), "codex");
  assert.equal(engineOf({ ...base, connection: "claude" }), "claude");
  assert.equal(engineOf({ ...base, connection: "google" }), "fx");
  assert.equal(engineOf({ ...base, connection: "chatgpt", engine: "codex" }), "codex");
});

test("AcpEngine completes initialize, session/new with HTTP MCP, prompt, setOption, fork and close", async (t) => {
  const dir = tempDir(t);
  const fakeAgent = path.join(dir, "fake-acp.mjs");
  fs.writeFileSync(fakeAgent, `
    import readline from "node:readline";
    const rl = readline.createInterface({ input: process.stdin });
    const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
    let mcpCount = 0;
    let lastOpt = null;
    rl.on("line", (line) => {
      if (!line.trim()) return;
      const m = JSON.parse(line);
      if (m.method === "initialize") {
        send({ jsonrpc: "2.0", id: m.id, result: {
          protocolVersion: 1,
          agentCapabilities: {
            mcpCapabilities: { http: true },
            sessionCapabilities: { fork: {}, systemPrompt: {} },
          },
        }});
      } else if (m.method === "session/new") {
        mcpCount = Array.isArray(m.params?.mcpServers) ? m.params.mcpServers.length : 0;
        send({ jsonrpc: "2.0", id: m.id, result: {
          sessionId: "sess-1",
          configOptions: [{ id: "model", name: "Model", type: "select", currentValue: "gpt-6-luna", options: [{ value: "gpt-6-luna", name: "GPT-6 Luna" }] }],
          models: { currentModelId: "gpt-6-luna[low]", availableModels: [{ modelId: "gpt-6-luna[low]" }, { modelId: "gpt-6-luna[high]" }] },
        }});
      } else if (m.method === "session/set_config_option") {
        lastOpt = m.params;
        send({ jsonrpc: "2.0", id: m.id, result: { configOptions: [{ id: "model", name: "Model", type: "select", currentValue: String(m.params.value) }] } });
      } else if (m.method === "session/prompt") {
        send({ jsonrpc: "2.0", method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "mcp=" + mcpCount + " opt=" + (lastOpt?.value || "") } } } });
        send({ jsonrpc: "2.0", id: m.id, result: { stopReason: "end_turn" } });
      } else if (m.method === "session/fork") {
        send({ jsonrpc: "2.0", id: m.id, result: { sessionId: "sess-1-fork" } });
      } else if (m.method === "session/close") {
        send({ jsonrpc: "2.0", id: m.id, result: {} });
      }
    });
  `);

  const server = http.createServer((_req, res) => { res.end("{}"); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());

  const updates: any[] = [];
  const engine = new AcpEngine({
    engine: "codex",
    command: process.execPath,
    args: [fakeAgent],
    cwd: dir,
    box: null,
    logFile: path.join(dir, "acp.log"),
    systemPrompt: [{ type: "text", text: "Be concise." }],
    mcpServers: [{ type: "http", name: "stolos", url: `http://127.0.0.1:${(server.address() as any).port}/door/s1`, headers: [] }],
    initialEffort: "high",
    onUpdate: (u) => updates.push(u),
    onPermission: async () => ({ outcome: { outcome: "selected", optionId: "yes" } }),
    onExit: () => {},
  });

  const started = await engine.start(null);
  assert.equal(started.sessionId, "sess-1");
  assert.ok(started.configOptions.some((c) => c.id === "effort"), "codex effort synthesized");

  const done = await engine.prompt([{ type: "text", text: "hi" }], 10_000);
  assert.equal(done.stopReason, "end_turn");
  assert.match(updates[0]?.content?.text ?? "", /mcp=1 opt=gpt-6-luna\[high\]/);

  const forked = await engine.fork();
  assert.equal(forked, "sess-1-fork");
  await engine.close(true);
  assert.equal(engine.alive, false);
});

test("Claude read-only helper profiles receive Read, Glob, and Grep (not Read-only)", (t) => {
  const dir = tempDir(t);
  const at = folderOf(path.join(dir, "data"), "run-1");
  fillFolder(at, { boxed: false, ask: false, rules: null, skills: new Map(), prompt: "", env: [] });
  const scout = fs.readFileSync(path.join(at.config, "agents", "scout.md"), "utf8");
  const reviewer = fs.readFileSync(path.join(at.config, "agents", "reviewer.md"), "utf8");
  assert.match(scout, /^tools: Read, Glob, Grep$/m);
  assert.match(reviewer, /^tools: Read, Glob, Grep$/m);
  assert.doesNotMatch(scout, /Bash|Edit|Write/);
  const cfg = JSON.parse(fs.readFileSync(path.join(at.config, "settings.json"), "utf8"));
  assert.ok(cfg.permissions.allow.includes("Glob") && cfg.permissions.allow.includes("Grep"));
});
