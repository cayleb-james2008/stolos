import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { toolCommand, toolPaths } from "../src/diff.ts";
import { searchRuns } from "../src/run-search.ts";

// The web lib files use bundler-style extensionless imports and JSX.
// Transform them with the Vite/Oxc toolchain already present in web/node_modules
// so these tests run under the server node:test command without a new runner.
const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const webRequire = createRequire(path.join(repoRoot, "web", "package.json"));
const React = webRequire("react");
const { renderToStaticMarkup } = webRequire("react-dom/server");
const vite: any = await import(pathToFileURL(path.join(repoRoot, "web", "node_modules", "vite", "dist", "node", "index.js")).href);

const libDir = path.join(repoRoot, "web", "src", "lib");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-weblib-"));
after(() => fs.rmSync(outDir, { recursive: true, force: true }));

function resolveSource(base: string): string {
  for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  throw new Error("Cannot resolve web module: " + base);
}

async function buildModule(file: string): Promise<string> {
  const outFile = path.join(outDir, path.basename(file).replace(/\.tsx?$/, ".mjs"));
  if (fs.existsSync(outFile)) return outFile;
  const source = fs.readFileSync(file, "utf8");
  const result = await vite.transformWithOxc(source, file, {
    lang: file.endsWith(".tsx") ? "tsx" : "ts",
    jsx: { runtime: "classic" },
    sourcemap: false,
  });
  let code = String(result.code);
  const specs: Array<[string, string]> = [];
  for (const m of code.matchAll(/(from\s+["'])([^"']+)(["'])/g)) {
    const spec = m[2];
    if (spec.startsWith(".")) {
      const dep = resolveSource(path.resolve(path.dirname(file), spec));
      const depOut = await buildModule(dep);
      specs.push([spec, "./" + path.basename(depOut)]);
    } else if (spec === "react") {
      specs.push([spec, pathToFileURL(webRequire.resolve("react")).href]);
    }
  }
  for (const [from, to] of specs) {
    code = code.replace(new RegExp("(from\\s+[\"'])" + from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([\"'])", "g"), "$1" + to + "$2");
  }
  fs.writeFileSync(outFile, code);
  return outFile;
}

async function loadWebLib(name: string): Promise<any> {
  return import(pathToFileURL(await buildModule(resolveSource(path.join(libDir, name)))).href);
}

const format = await loadWebLib("format");
const search = await loadWebLib("search");
const tools = await loadWebLib("tools");
const { Markdown } = await loadWebLib("markdown");

function renderMarkdown(text: string): string {
  return renderToStaticMarkup(React.createElement(Markdown, { text }));
}

test("format helpers render times, numbers, bytes and masked paths", () => {
  assert.equal(format.timeAgo(1000, 1000), "now");
  assert.equal(format.timeAgo(1000, 10_999), "now");
  assert.equal(format.timeAgo(1000, 11_000), "10s");
  assert.equal(format.timeAgo(1000, 60_000), "59s");
  assert.equal(format.timeAgo(1000, 61_000), "1m");
  assert.equal(format.timeAgo(1000, 1000 + (59 * 60 + 59) * 1000), "59m");
  assert.equal(format.timeAgo(1000, 1000 + 3600 * 1000), "1h");
  assert.equal(format.timeAgo(1000, 1000 + (23 * 3600 + 59 * 60) * 1000), "23h");
  assert.equal(format.timeAgo(1000, 1000 + 24 * 3600 * 1000), "1d");
  assert.equal(format.timeAgo(5000, 1000), "now", "future timestamps clamp to now");

  assert.match(format.fmtClock(Date.UTC(2026, 0, 1, 13, 5)), /^\d{2}:\d{2}$/);
  assert.match(format.fmtClockSec(Date.UTC(2026, 0, 1, 13, 5, 9)), /^\d{2}:\d{2}:\d{2}$/);

  assert.equal(format.fmtNum(null), "—");
  assert.equal(format.fmtNum(undefined), "—");
  assert.equal(format.fmtNum(Number.NaN), "—");
  assert.equal(format.fmtNum(Number.POSITIVE_INFINITY), "—");
  assert.equal(format.fmtNum(0), "0");
  assert.equal(format.fmtNum(1234567), "1,234,567");

  assert.equal(format.fmtBytes(null), "");
  assert.equal(format.fmtBytes(undefined), "");
  assert.equal(format.fmtBytes(0), "0 B");
  assert.equal(format.fmtBytes(1023), "1023 B");
  assert.equal(format.fmtBytes(1024), "1.0 KB");
  assert.equal(format.fmtBytes(1536), "1.5 KB");
  assert.equal(format.fmtBytes(10239), "10.0 KB");
  assert.equal(format.fmtBytes(10 * 1024), "10 KB");
  assert.equal(format.fmtBytes(1024 * 1024), "1.0 MB");
  assert.equal(format.fmtBytes(1024 * 1024 * 1.5), "1.5 MB");

  assert.equal(format.maskHome("", "/home/cayleb"), "");
  assert.equal(format.maskHome("/home/cayleb", "/home/cayleb"), "~");
  assert.equal(format.maskHome("/home/cayleb", "/home/cayleb/"), "~", "trailing slash on home is ignored");
  assert.equal(format.maskHome("/home/cayleb/Desktop/Stolos", "/home/cayleb"), "~/Desktop/Stolos");
  assert.equal(format.maskHome("/home/cayleb2/file", "/home/cayleb"), "/home/cayleb2/file", "prefix match must be a path segment");
  assert.equal(format.maskHome("/tmp/file", undefined), "/tmp/file");

  assert.equal(format.resolveHome({ home: "/home/owner", dataDir: "/x" }), "/home/owner");
  assert.equal(format.resolveHome({ dataDir: "/home/owner/.local/share/fleet-ide" }), "/home/owner");
  assert.equal(format.resolveHome({ dataDir: "/.local/share/fleet-ide" }), undefined);
  assert.equal(format.resolveHome({ dataDir: "relative/.local/share/fleet-ide" }), undefined);
  assert.equal(format.resolveHome({ dataDir: "/home/owner/other" }), undefined);
  assert.equal(format.resolveHome({}), undefined);

  assert.equal(format.basename("/a/b/c.txt"), "c.txt");
  assert.equal(format.basename("/a/b/"), "b");
  assert.equal(format.basename(""), "");
  assert.equal(format.shortPath("/a/b/c.txt", 42), "/a/b/c.txt");
  const long = "/a/very/long/path/that/exceeds/the/default/limit/file.txt";
  assert.equal(format.shortPath(long).length, 42);
  assert.ok(format.shortPath(long).startsWith("…"));
  assert.ok(format.shortPath(long).endsWith("file.txt"));
  assert.equal(format.shortPath("abcdefghij", 5), "…ghij");
});

function transcript(items: any[], toolMap: Record<string, any> = {}): any {
  return { items, tools: toolMap };
}

test("searchTranscript matches case-insensitively across messages, tools, plans, notices and proofs", () => {
  const long = "prefix ".repeat(12) + "NeedleInHaystack " + "tail ".repeat(40);
  const tr = transcript(
    [
      { kind: "message", id: "m1", role: "user", text: "Hello NEEDLE world", at: 10 },
      { kind: "message", id: "m2", role: "agent", text: "other needle text", at: 20 },
      { kind: "message", id: "m3", role: "thought", text: "needle thought", at: 30 },
      { kind: "message", id: "m4", role: "steer", text: "needle steer", at: 40 },
      {
        kind: "message",
        id: "m5",
        role: "user",
        text: "message without match",
        at: 50,
        images: [
          { mimeType: "image/png", name: "needle-shot.png" },
          { mimeType: "image/jpeg" },
        ],
      },
      { kind: "notice", id: "n1", text: "a NEedle notice", at: 60 },
      { kind: "plan", id: "p1", entries: [{ content: "first" }, { content: "needle step" }], at: 70 },
      { kind: "tool", id: "t:tool1" },
      { kind: "tool", id: "t:missing" },
      { kind: "proof", id: "pr1", gate: { verdict: "NEEDS_CHECK", summary: "needle proof", receiptText: "needle receipt" }, at: 90 },
      { kind: "message", id: "m6", role: "agent", text: long, at: 100 },
      { kind: "message", id: "empty", role: "agent", text: "   ", at: 110 },
    ],
    {
      tool1: {
        toolCallId: "tool1",
        title: "Run needle tool",
        name: "shell",
        rawInput: { command: "grep needle" },
        rawOutput: { stdout: "needle output" },
      },
    },
  );

  assert.deepEqual(search.searchTranscript(tr, "   "), [], "blank query returns no matches");
  const hits = search.searchTranscript(tr, "NeEdLe");
  assert.deepEqual(
    hits.map((h: any) => [h.id, h.kind]),
    [
      ["m1", "You"],
      ["m2", "Fleet"],
      ["m3", "Thought"],
      ["m4", "Steer"],
      ["m5:img", "Image"],
      ["n1", "Notice"],
      ["p1", "Plan"],
      ["t:tool1", "Tool"],
      ["pr1", "Proof"],
      ["m6", "Fleet"],
    ],
  );
  assert.equal(hits[0].snippet, "Hello NEEDLE world");
  assert.equal(hits[0].at, 10);
  assert.equal(hits[1].snippet, "other needle text");
  assert.equal(hits[4].snippet, "needle-shot.png image/jpeg", "image name falls back to mime type");
  assert.match(hits[6].snippet, /first · needle step/);
  assert.match(hits[7].snippet, /Run needle tool shell \$ grep needle needle output/);
  assert.equal(hits[7].at, 0);
  assert.match(hits[8].snippet, /NEEDS_CHECK needle proof needle receipt/);

  const longHit = hits[9].snippet;
  assert.ok(longHit.startsWith("…"), "long match before text gets a leading ellipsis");
  assert.ok(longHit.includes("NeedleInHaystack"));
  assert.ok(longHit.endsWith("…"), "truncated tail gets a trailing ellipsis");
  assert.ok(longHit.length <= 152, "snippet is bounded");

  const limited = search.searchTranscript(tr, "NEEDLE", 3);
  assert.deepEqual(limited.map((h: any) => h.id), ["m1", "m2", "m3"]);
  assert.deepEqual(search.searchTranscript(tr, "absent-term"), []);
});

test("web and server search share snippet rules but keep their own query, limits and make malformed fields safe", () => {
  const windowText = "prefix ".repeat(12) + "NeedleInHaystack " + "tail ".repeat(40);
  const whitespaceText = "  hello\n\t NEEDLE   world  ";
  const tr = transcript([
    { kind: "message", id: "m1", role: "user", text: windowText, at: 10 },
    { kind: "message", id: "m2", role: "agent", text: whitespaceText, at: 20 },
    { kind: "message", id: "m3", role: "agent", text: "literal a.b and CAFÉ 🧭 日本語", at: 30 },
    { kind: "message", id: "m4", role: "agent", text: "axb café", at: 40 },
    { kind: "message", id: "missing", role: "agent", at: 50 },
    { kind: "message", id: "nulltext", role: "agent", text: null, at: 55 },
    { kind: "message", id: "num", role: "agent", text: 12345, at: 57 },
    { kind: "plan", id: "plan", entries: [{ content: null }, { content: "needle step" }], at: 60 },
    { kind: "tool", id: "t:nope" },
  ]);
  const events: any[] = [
    { seq: 1, at: 10, sessionId: "s1", type: "user.message", data: { text: windowText } },
    { seq: 2, at: 20, sessionId: "s1", type: "notice", data: { text: whitespaceText } },
    { seq: 3, at: 30, sessionId: "s1", type: "notice", data: { text: "literal a.b and CAFÉ 🧭 日本語" } },
    { seq: 4, at: 40, sessionId: "s1", type: "notice", data: { text: "axb café" } },
    { seq: 5, at: 50, sessionId: "s1", type: "notice", data: {} },
    { seq: 6, at: 55, sessionId: "s1", type: "plan", data: { entries: "bad" } },
    { seq: 7, at: 60, sessionId: "s1", type: "plan", data: { entries: [{ content: null }, { content: "needle step" }] } },
    { seq: 8, at: 70, sessionId: "s1", type: "tool.call", data: { tool: null } },
    { seq: 9, at: 80, sessionId: "s1", type: "gate", data: { result: null } },
    { seq: 10, at: 90, sessionId: "s1", type: "message.delta", data: { role: "agent", text: 12345 } },
  ];
  const store = {
    listSessions: () => [{ id: "s1", projectId: "p1", fxSessionId: null, title: "Window run", createdAt: 1, updatedAt: 1, status: "idle" as const, turns: 1 }],
    readEvents: (id: string) => (id === "s1" ? events : []),
  };
  const web = (q: string, limit?: number) => search.searchTranscript(tr, q, limit).map((h: any) => [h.id, h.snippet]);
  const srv = (q: string, opts?: any) => searchRuns(store, q, opts).results.map((r) => [r.seq, r.snippet]);

  assert.deepEqual(search.searchTranscript(tr, ""), []);
  assert.deepEqual(search.searchTranscript(tr, "  \t\n "), []);
  assert.deepEqual(searchRuns(store, ""), { query: "", results: [], truncated: false, sessionsScanned: 0, eventsScanned: 0 });
  assert.deepEqual(searchRuns(store, "  \t\n "), { query: "", results: [], truncated: false, sessionsScanned: 0, eventsScanned: 0 });

  assert.deepEqual(web("  NeEdLe  "), web("needle"));
  assert.deepEqual(srv("  NeEdLe  ").map((r) => r[0]), [1, 2, 7]);
  assert.equal(searchRuns(store, "  NeEdLe  ").query, "NeEdLe", "server keeps trimmed original query case in the response");
  const needleHits = web("needle");
  assert.deepEqual(needleHits.map((r: any) => r[0]), ["m1", "m2", "plan"]);
  assert.deepEqual(needleHits[1], ["m2", "hello NEEDLE world"]);
  assert.ok(needleHits[0][1].startsWith("…refix "));
  assert.ok(needleHits[0][1].includes("NeedleInHaystack"));
  assert.ok(needleHits[0][1].endsWith("…"));
  assert.equal(needleHits[0][1].length, 152);
  const shared = srv("needle");
  assert.deepEqual(shared.map((r) => r[0]), [1, 2, 7]);
  assert.equal(shared[0][1], needleHits[0][1], "shared window snippet matches web for long text");
  assert.equal(shared[1][1], web("needle")[1][1], "shared whitespace flatten matches web");
  assert.equal(web("needle")[2][1], "· needle step", "web keeps an empty plan separator before trimming");
  assert.equal(shared[2][1], "needle step", "server drops empty plan entries");

  assert.deepEqual(web("a.b").map((r: any) => r[0]), ["m3"], "punctuation is literal, not a regex");
  assert.deepEqual(srv("a.b").map((r) => r[0]), [3]);
  assert.equal(srv("a.b")[0][1], web("a.b")[0][1]);
  assert.deepEqual(web("CAFÉ").map((r: any) => r[0]), ["m3", "m4"]);
  assert.deepEqual(srv("CAFÉ").map((r) => r[0]), [3, 4]);
  assert.deepEqual(web("café").map((r: any) => r[0]), ["m3", "m4"]);
  assert.deepEqual(srv("café").map((r) => r[0]), [3, 4]);
  assert.deepEqual(web("🧭").map((r: any) => r[0]), ["m3"]);
  assert.deepEqual(srv("🧭").map((r) => r[0]), [3]);
  assert.deepEqual(web("日本語").map((r: any) => r[0]), ["m3"]);
  assert.deepEqual(srv("日本語").map((r) => r[0]), [3]);

  assert.deepEqual(web("12345").map((r: any) => r[0]), ["num"], "missing/null fields stay safe and numeric text is stringified");
  assert.deepEqual(srv("12345").map((r) => r[0]), [10]);
  assert.equal(srv("12345")[0][1], web("12345")[0][1]);
  assert.deepEqual(web("undefined"), []);
  assert.deepEqual(srv("undefined"), []);
  assert.deepEqual(web("null"), []);
  assert.deepEqual(srv("null"), []);

  assert.deepEqual(web("needle", 1).map((r: any) => r[0]), ["m1"], "web keeps its own result limit");
  assert.deepEqual(srv("needle", { limit: 1 }).map((r) => r[0]), [1], "server keeps its own result limit");

  const veryLong = "a".repeat(30_000) + "NEEDLE";
  const longTr = transcript([{ kind: "message", id: "long", role: "agent", text: veryLong, at: 1 }]);
  const longStore = {
    listSessions: () => [{ id: "long", projectId: "p1", fxSessionId: null, title: "Long", createdAt: 1, updatedAt: 1, status: "idle" as const, turns: 1 }],
    readEvents: () => [{ seq: 1, at: 1, sessionId: "long", type: "notice", data: { text: veryLong } }],
  };
  const webLong = search.searchTranscript(longTr, "needle");
  assert.equal(webLong.length, 1, "web has no per-event clip and finds the tail");
  assert.ok(webLong[0].snippet.endsWith("NEEDLE"));
  const serverLong = searchRuns(longStore, "needle");
  assert.equal(serverLong.results.length, 0, "server keeps the 24k per-event clip");
  assert.equal(serverLong.truncated, true);
  assert.equal(searchRuns(longStore, "aaaa").results[0].snippet, search.searchTranscript(longTr, "aaaa")[0].snippet, "matches inside the clip keep the same window");
});

test("tool helpers extract paths, cwd, commands, output and subtitles", () => {
  assert.equal(tools.toolPathOf(null), "");
  assert.equal(tools.toolPathOf("str"), "");
  assert.equal(tools.toolPathOf({}), "");
  assert.equal(tools.toolPathOf({ path: 123, file_path: "src/a.ts", path2: "x" }), "src/a.ts");
  assert.equal(tools.toolPathOf({ filePath: "src/b.ts", path: "ignored" }), "ignored", "key order is part of the contract");
  assert.equal(tools.toolPathOf({ file: "README.md" }), "README.md");

  assert.equal(tools.toolCwdOf(undefined), "");
  assert.equal(tools.toolCwdOf({ directory: "/repo" }), "/repo");
  assert.equal(tools.toolCwdOf({ cwd: "/first", workdir: "/second" }), "/first");
  assert.equal(tools.toolCwdOf({ workdir: 5 }), "");

  assert.equal(tools.toolCommandOf(null), "");
  assert.equal(tools.toolCommandOf({ script: "npm test" }), "npm test");
  assert.equal(tools.toolCommandOf({ command: ["node", 1, "check.mjs"] }), "node 1 check.mjs", "array command joins with spaces");
  assert.equal(tools.toolCommandOf({ command: "echo hi", cmd: "ignored" }), "echo hi");

  assert.equal(tools.toolOutputText(null), "");
  assert.equal(tools.toolOutputText(undefined), "");
  assert.equal(tools.toolOutputText({ rawOutput: "plain" } as any), "plain");
  assert.equal(
    tools.toolOutputText({
      rawOutput: { stdout: "out", stderr: "err", output: "o", text: "t", result: "r" },
      content: [
        { type: "content", content: { type: "text", text: "c1" } },
        { type: "text", text: "c2" },
        null,
      ],
    } as any),
    "out\nerr\no\nt\nr\nc1\nc2",
  );
  assert.equal(tools.toolOutputText({ rawOutput: { nested: { ok: 1 } } } as any), '{"nested":{"ok":1}}');
  assert.equal(tools.toolOutputText({ rawOutput: { within: "  padded  " } } as any), '{"within":"  padded  "}');

  assert.equal(tools.toolInputText({ rawInput: undefined } as any), "");
  assert.equal(tools.toolInputText({ rawInput: { a: 1, b: ["x"] } } as any), '{\n  "a": 1,\n  "b": [\n    "x"\n  ]\n}');
  const circular: any = {};
  circular.self = circular;
  assert.equal(tools.toolInputText({ rawInput: circular } as any), "[object Object]");

  assert.equal(tools.toolSubtitle({ rawInput: { command: "node check.mjs", path: "ignored.txt" } } as any), "$ node check.mjs");
  assert.equal(tools.toolSubtitle({ rawInput: { path: "src/a.ts" } } as any), "src/a.ts");
  assert.equal(tools.toolSubtitle({ rawInput: {} } as any), "");
});

test("server and web tool-input parsers keep their documented behavior", () => {
  const arrayInput = Object.assign(["x"], { path: "weird.txt", command: "weird" });
  const cases: Array<{ name: string; input: unknown; path: [string | null, string]; command: [string, string] }> = [
    { name: "null", input: null, path: [null, ""], command: ["", ""] },
    { name: "undefined", input: undefined, path: [null, ""], command: ["", ""] },
    { name: "raw command string", input: "echo hi", path: [null, ""], command: ["echo hi", ""] },
    { name: "number", input: 42, path: [null, ""], command: ["", ""] },
    { name: "boolean", input: true, path: [null, ""], command: ["", ""] },
    { name: "plain array", input: [], path: [null, ""], command: ["", ""] },
    { name: "array with named fields", input: arrayInput, path: [null, "weird.txt"], command: ["", "weird"] },
    { name: "empty object", input: {}, path: [null, ""], command: ["", ""] },
    { name: "empty path does not stop server", input: { path: "", file_path: "src/a.ts" }, path: ["src/a.ts", ""], command: ["", ""] },
    { name: "type mismatch then valid path and extra field", input: { path: 123, file_path: "src/a.ts", extra: "x" }, path: ["src/a.ts", "src/a.ts"], command: ["", ""] },
    { name: "path key order", input: { filePath: "src/b.ts", path: "ignored" }, path: ["ignored", "ignored"], command: ["", ""] },
    { name: "remaining path keys", input: { target: "t", file: "f", filename: "n" }, path: ["t", "t"], command: ["", ""] },
    { name: "empty filename", input: { filename: "" }, path: [null, ""], command: ["", ""] },
    { name: "non-string paths", input: { path: ["x"], file_path: null, file: 5 }, path: [null, ""], command: ["", ""] },
    { name: "empty command does not stop server", input: { command: "", cmd: "ls" }, path: [null, ""], command: ["ls", ""] },
    { name: "command key order with type mismatch", input: { command: 123, cmd: null, script: "npm test", command_line: "ignored" }, path: [null, ""], command: ["npm test", "npm test"] },
    { name: "first command string wins", input: { command: "echo hi", cmd: "ignored" }, path: [null, ""], command: ["echo hi", "echo hi"] },
    { name: "command array joins String values", input: { command: ["node", 1, null, "check.mjs"] }, path: [null, ""], command: ["node 1 null check.mjs", "node 1 null check.mjs"] },
    { name: "argv only on server", input: { argv: ["git", "status"] }, path: [null, ""], command: ["git status", ""] },
    { name: "commands only on server", input: { commands: ["npm ci", "npm test"] }, path: [null, ""], command: ["npm ci && npm test", ""] },
    { name: "empty commands array", input: { commands: [] }, path: [null, ""], command: ["", ""] },
    { name: "input key only on server", input: { input: "pwd" }, path: [null, ""], command: ["pwd", ""] },
    { name: "empty command array blocks argv", input: { command: [], argv: ["x"] }, path: [null, ""], command: ["", ""] },
    { name: "empty argv blocks commands", input: { argv: [], commands: ["a"] }, path: [null, ""], command: ["", ""] },
    { name: "non-array command falls through to argv", input: { command: {}, argv: ["x"] }, path: [null, ""], command: ["x", ""] },
    { name: "mismatched input field and command_line", input: { input: 5, command_line: "cl", extra: true }, path: [null, ""], command: ["cl", "cl"] },
    { name: "path and command together", input: { path: "a", command: "ls" }, path: ["a", "a"], command: ["ls", "ls"] },
    { name: "command array beats argv", input: { command: ["a"], argv: ["b"] }, path: [null, ""], command: ["a", "a"] },
    { name: "empty file does not stop server", input: { file: "", filename: "fallback" }, path: ["fallback", ""], command: ["", ""] },
    { name: "all path values wrong type or empty", input: { file: 0, path: false, file_path: "" }, path: [null, ""], command: ["", ""] },
  ];
  for (const c of cases) {
    assert.deepEqual([toolPaths(c.input), tools.toolPathOf(c.input)], c.path, `${c.name}: path`);
    assert.deepEqual([toolCommand(c.input), tools.toolCommandOf(c.input)], c.command, `${c.name}: command`);
  }
});

test("Markdown renders safe inline and block markdown without raw HTML injection", () => {
  const empty = renderMarkdown("");
  assert.match(empty, /^<div class="md">/);
  assert.ok(empty.includes("\u00a0") || empty.includes("&nbsp;"), "empty markdown keeps the placeholder space");

  const unsafe = renderMarkdown('<img src=x onerror="alert(1)"> <script>alert(2)</script>\n\n[j](javascript:alert(3))');
  assert.ok(unsafe.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"), "raw HTML is escaped text");
  assert.ok(unsafe.includes("&lt;script&gt;alert(2)&lt;/script&gt;"));
  assert.equal(unsafe.includes("<img"), false);
  assert.equal(unsafe.includes("<script"), false);
  assert.equal(unsafe.includes("javascript:alert(3)</a>"), false, "javascript link is not turned into an anchor");
  assert.ok(unsafe.includes("[j](javascript:alert(3))") || unsafe.includes("javascript:alert(3)"));

  const inline = renderMarkdown(
    "**bold** and __strong__ and *em* and _italic_ and ~~gone~~ and `code` and [site](https://example.com/a?b=1) and [top](#section)",
  );
  assert.ok(inline.includes("<strong>bold</strong>"));
  assert.ok(inline.includes("<strong>strong</strong>"));
  assert.ok(inline.includes("<em>em</em>"));
  assert.ok(inline.includes("<em>italic</em>"));
  assert.ok(inline.includes("<s>gone</s>"));
  assert.ok(inline.includes("<code>code</code>"));
  assert.ok(inline.includes('href="https://example.com/a?b=1" target="_blank" rel="noreferrer noopener"'));
  assert.ok(inline.includes('href="#section"'));

  const blocks = renderMarkdown(
    [
      "# Title",
      "## Sub",
      "#### Deep",
      "",
      "line one",
      "line two",
      "",
      "> quoted **line**",
      "",
      "---",
      "",
      "- item one",
      "  continued",
      "- item two",
      "",
      "1. first",
      "2. second",
      "",
      "```ts",
      "const x = 1 < 2;",
      "```",
      "",
      "| Name | Value |",
      "| --- | :---: |",
      "| alpha | `β` |",
    ].join("\r\n"),
  );
  assert.ok(blocks.includes("<h1>Title</h1>"));
  assert.ok(blocks.includes("<h2>Sub</h2>"));
  assert.ok(blocks.includes("<h3>Deep</h3>"), "h4 maps to h3");
  assert.ok(blocks.includes("line one<br/>line two"));
  assert.ok(blocks.includes("<blockquote>quoted <strong>line</strong></blockquote>"));
  assert.ok(blocks.includes("<hr/>"));
  assert.ok(blocks.includes("<ul><li>item one continued</li><li>item two</li></ul>"));
  assert.ok(blocks.includes("<ol><li>first</li><li>second</li></ol>"));
  assert.ok(blocks.includes('<pre data-lang="ts"><code>const x = 1 &lt; 2;</code></pre>'));
  assert.ok(blocks.includes("<table><thead><tr><th>Name</th><th>Value</th></tr></thead>"));
  assert.ok(blocks.includes("<td>alpha</td><td><code>β</code></td>"));
});
