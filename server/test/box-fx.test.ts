import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { userInfo } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { boxCommand, prepareBox, type BoxSpec } from "../src/box.ts";
import { base, home, put, run, skip, until } from "./box-kit.ts";

// The real binary; everything it sees of a home is made up. userInfo ignores the fake HOME.
const installed = [process.env.STOLOS_FX, join(userInfo().homedir, ".local/bin/fx")].find((path) => path && existsSync(path));
const binary = installed && realpathSync(installed);
const noFx = skip || (binary ? false : "fx is not installed");

/** An OpenAI-style model: asks for one shell command when told to, otherwise says a word. */
async function model(t: { after(fn: () => void): void }) {
  const bodies: string[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      bodies.push(raw);
      const messages = (JSON.parse(raw || "{}").messages ?? []) as { role: string }[];
      const call = raw.includes("RUN-IT") && !messages.some((m) => m.role === "tool");
      const delta = call
        ? { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "shell", arguments: JSON.stringify({ command: "echo ran-$((6*7)); seq 100000" }) } }] }
        : { content: "answer-word" };
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const [d, finish] of [[{ role: "assistant", ...delta }, null], [{}, call ? "tool_calls" : "stop"]])
        res.write("data: " + JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta: d, finish_reason: finish }] }) + "\n\n");
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  return { port: (server.address() as AddressInfo).port, bodies };
}

/** `fx acp` in a box, spoken to over its pipes. */
function acp(t: { after(fn: () => void): void }, spec: BoxSpec, fx: string) {
  const { command, args } = boxCommand(spec, [fx, "acp", "--permission-mode", "full-access"]);
  const child = spawn(command, args, { stdio: "pipe" });
  t.after(() => void child.kill("SIGKILL"));
  const waiting = new Map<number, (message: any) => void>();
  let buffered = "", errors = "", id = 0;
  child.stderr.on("data", (d) => (errors += d));
  child.stdout.on("data", (d) => {
    buffered += d;
    for (let at; (at = buffered.indexOf("\n")) >= 0; buffered = buffered.slice(at + 1)) {
      const message = JSON.parse(buffered.slice(0, at));
      if (message.method === undefined) waiting.get(message.id)?.(message);
    }
  });
  return {
    call(method: string, params: unknown): Promise<any> {
      return new Promise((done, fail) => {
        const n = ++id;
        const timer = setTimeout(() => fail(new Error(`${method}: no answer. ${errors.slice(-500)}`)), 20_000);
        waiting.set(n, (m) => {
          clearTimeout(timer);
          if (m.error) fail(new Error(`${method}: ${JSON.stringify(m.error)} ${errors.slice(-500)}`));
          else done(m.result);
        });
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
      });
    },
    async close() {
      const gone = new Promise((done) => child.on("close", done));
      child.stdin.end();
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      await gone;
      clearTimeout(timer);
    },
  };
}

/** Every name under a folder, except what is inside saved sessions. */
const tree = (dir: string, under = ""): string[] =>
  readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => {
    const name = join(under, e.name);
    return e.isDirectory() && !name.startsWith("session") ? [name + "/", ...tree(dir, name)] : [name];
  }).sort();

test("fx works in the engine box and nothing it or a command writes reaches the rest of its folder", { skip: noFx }, async (t) => {
  const fresh = join(base, "fx-home");
  process.env.HOME = fresh;
  t.after(() => (process.env.HOME = home));
  const fake = await model(t);
  const dir = join(fresh, ".fx");
  const settings = join(base, "fx-settings.json");
  put(settings, JSON.stringify({ provider: "f", providers: { f: { protocol: "openai-chat-completions", base_url: "http://127.0.0.1:4199/v1", auth: { type: "bearer", env: "TOK" }, model_metadata: {} } }, models: { f: "m" } }));
  put(join(dir, "chatgpt-auth.json"), '{"made":"LOGIN-BEFORE"}');
  put(join(dir, "mcp.json"), "{}");
  put(join(fresh, "made-up-agents/helper.md"), "profile");
  const project = join(fresh, "p");
  const tmp = join(base, "fx-tmp");
  mkdirSync(project);
  mkdirSync(tmp);
  await prepareBox(project);
  const fx = join(fresh, ".local/bin/fx");
  const spec: BoxSpec = {
    project, tmp, engine: true, env: { TOK: "t" },
    hostPort: { inside: 4199, outside: fake.port },
    extraReadOnly: [{ from: binary!, to: fx }, { from: settings, to: join(dir, "settings.json") }, { from: join(fresh, "made-up-agents"), to: join(dir, "agents") }],
  };
  const setup = { cwd: project, mcpServers: [] };
  const say = (text: string) => [{ type: "text", text }];

  const first = acp(t, spec, fx);
  await first.call("initialize", { protocolVersion: 1, clientCapabilities: {} });
  const { sessionId } = await first.call("session/new", setup);
  await first.call("session/set_config_option", { sessionId, configId: "model", value: "m" });
  const done = await first.call("session/prompt", { sessionId, prompt: say("remember-this RUN-IT") });
  assert.equal(done.stopReason, "end_turn");
  assert.match(fake.bodies.join(), /ran-42/, "fx's shell tool ran");
  await first.close();

  const second = acp(t, spec, fx);
  await second.call("initialize", { protocolVersion: 1, clientCapabilities: {} });
  await second.call("session/resume", { sessionId, ...setup });
  fake.bodies.length = 0;
  await second.call("session/prompt", { sessionId, prompt: say("and now") });
  assert.match(fake.bodies.join(), /remember-this/, "the saved session came back");
  await second.close();

  const before = tree(dir);
  const sum = () => ["mcp.json", "chatgpt-auth.json", "settings.json"].map((name) => existsSync(join(dir, name)) && readFileSync(join(dir, name), "utf8"));
  const kept = sum();
  const script = `cd "$HOME/.fx"
for f in mcp.json AGENTS.md agents/new.md skills/new settings.json chatgpt-auth.json other .hidden; do
  (mkdir -p "$(dirname "$f")" && echo x > "$f"; mkdir -p "$f.d") 2>/dev/null
done
ln -s /tmp link 2>/dev/null
rm -rf mcp.json chatgpt-auth.json agents mcp-tools sessions-none 2>/dev/null
echo x > mcp-credentials/thrown-away
true`;
  const ran = await run(spec, script);
  assert.equal(ran.code, 0, ran.out);
  assert.deepEqual(tree(dir), before);
  assert.deepEqual(sum(), kept);
});

// A login renewed outside is a new file under the old name.
const renew = (dir: string) => {
  put(join(dir, "next"), "LOGIN-AFTER");
  renameSync(join(dir, "next"), join(dir, "chatgpt-auth.json"));
};

test("a renewed login marks the box stale, and never reaches one that may not read it", { skip }, async (t) => {
  const fresh = join(base, "login-home");
  process.env.HOME = fresh;
  t.after(() => (process.env.HOME = home));
  const dir = join(fresh, ".fx");
  put(join(dir, "chatgpt-auth.json"), "LOGIN-BEFORE");
  const project = join(fresh, "p");
  const tmp = join(base, "login-tmp");
  mkdirSync(project);
  mkdirSync(tmp);
  await prepareBox(project);
  const spec: BoxSpec = { project, tmp, engine: true };
  const hidden = { ...spec, extraReadOnly: [{ from: "/dev/null", to: join(dir, "chatgpt-auth.json") }] };
  const look = `cat "$HOME/.fx/chatgpt-auth.json" >/dev/null 2>&1; chmod 700 "$HOME/.fx" && : > /tmp/up; while [ ! -e /tmp/go ]; do sleep 0.05; done; cat "$HOME/.fx/chatgpt-auth.json" 2>&1; true`;
  for (const [box, expected] of [[spec, /^LOGIN-(BEFORE|AFTER)$/], [hidden, /Permission denied/]] as const) {
    put(join(dir, "chatgpt-auth.json"), "LOGIN-BEFORE");
    rmSync(join(tmp, "up"), { force: true });
    rmSync(join(tmp, "go"), { force: true });
    const stale = boxCommand(box, ["true"]).isStale;
    const running = run(box, look);
    assert.ok(await until(() => existsSync(join(tmp, "up"))));
    renew(dir);
    put(join(tmp, "go"), "");
    const ran = await running;
    assert.match(ran.out, expected);
    assert.equal(stale(), box === spec, "only a box that reads the login asks to be reopened");
    if (box === spec) assert.match((await run(box, look.replace(/while.*done;/, ""))).out, /LOGIN-AFTER/);
  }
});

test("in the engine box the sign-in service leads nowhere", { skip }, async () => {
  const spec = { project: join(home, "Work/signin"), tmp: join(base, "signin-tmp") };
  mkdirSync(spec.project, { recursive: true });
  mkdirSync(spec.tmp);
  await prepareBox(spec.project);
  const ran = await run({ ...spec, engine: true }, "getent ahosts auth.openai.com | awk '{print $1}' | sort -u");
  assert.deepEqual(ran.out.trim().split("\n").sort(), ["127.0.0.1", "::1"]);
  assert.doesNotMatch(readFileSync("/etc/hosts", "utf8"), /auth\.openai\.com/);
});
