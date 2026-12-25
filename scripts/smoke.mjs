// One real job, end to end: the app on a throwaway data folder, his saved model key, a free model.
//   npm run smoke                                   the free model
//   npm run smoke -- --model opencode-go/<id>       any model you name
//   npm run smoke -- --project DIR --ask "words"    any request, in a folder you made for it; prints the answer
// Exits 0 only when the result is VERIFIED, or for a request of your own when it came to a good end.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { model: { type: "string" }, project: { type: "string" }, ask: { type: "string" } } });
if (!values.project !== !values.ask) fail("--project and --ask go together.");
const [chosenConnection, ...rest] = values.model?.split("/") ?? [];
const chosenModel = rest.join("/");
if (values.model && (!chosenConnection || !chosenModel)) fail("Give --model as connection/model.");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-smoke-"));
const project = values.project ? path.resolve(values.project) : path.join(root, "project");
const data = process.env.FLEET_IDE_DATA || path.join(root, "data");
const files = {
  "package.json": '{"type":"module","scripts":{"test":"node --test"}}\n',
  "add.js": "export const add = (a, b) => a - b;\n",
  "add.test.js": 'import test from "node:test";\nimport assert from "node:assert";\nimport { add } from "./add.js";\ntest("add", () => assert.equal(add(1, 2), 3));\n',
};
if (!values.project) {
  fs.mkdirSync(project);
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(project, name), content);
  execFileSync("git", ["init", "-q"], { cwd: project });
}
fs.mkdirSync(data, { recursive: true, mode: 0o700 });
// Notes of its own: a try-out must not write into his.
fs.mkdirSync(path.join(root, "notes"));
const settings = values.model ? { model: { connection: chosenConnection, model: chosenModel } } : {};
fs.writeFileSync(path.join(data, "state.json"), JSON.stringify({ version: 1, projects: [], sessions: [], settings }));

const port = await new Promise((done) => {
  const probe = net.createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});
const app = spawn(process.execPath, [path.join(import.meta.dirname, "../server/src/main.ts")], {
  // His key is looked up as the installed app saved it; the app reads it, this script never does.
  env: { FLEET_IDE_KEY_STORE: path.join(os.homedir(), ".local/share/fleet-ide"), ...process.env, FLEET_IDE_PORT: String(port), FLEET_IDE_DATA: data, FLEET_IDE_VAULT: path.join(root, "notes"), FLEET_IDE_PRACTICE_MS: "0" },
  stdio: ["ignore", "ignore", "inherit"],
});

async function api(url, body) {
  const res = await fetch("http://127.0.0.1:" + port + url, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || url + " answered " + res.status);
  return json;
}
const pause = () => new Promise((done) => setTimeout(done, 200));

function cleanup() {
  app.kill();
  fs.rmSync(root, { recursive: true, force: true });
}
function fail(message) {
  console.error(message);
  process.exit(1);
}

try {
  for (let i = 0; ; i++) {
    try {
      await api("/api/health");
      break;
    } catch (err) {
      if (i > 150 || app.exitCode !== null) throw err;
      await pause();
    }
  }
  const all = (await api("/api/connections")).connections;
  let connection = chosenConnection;
  let model = chosenModel;
  if (values.model) {
    const service = all.find((c) => c.id === connection);
    if (service?.state !== "ready") throw new Error((service?.name ?? connection) + " is not ready: " + (service?.note ?? "add its key in Stolos."));
  } else {
    for (const pref of ["openrouter", "nvidia-nim", "opencode-go"]) {
      const service = all.find((c) => c.id === pref && c.state === "ready");
      const free = service?.models.find((m) => m.free);
      if (service && free) { connection = service.id; model = free.id; break; }
    }
    if (!connection || !model) throw new Error("No free model is connected. Add an OpenRouter or NVIDIA NIM key in Settings, or pass --model.");
  }

  const { project: added } = await api("/api/projects", { path: project });
  const { session } = await api("/api/sessions", { projectId: added.id });
  if (!values.model) await api("/api/sessions/" + session.id + "/model", { connection, model });
  await api("/api/sessions/" + session.id + "/prompt", { text: values.ask ?? "add() in add.js is wrong. Fix it and run the tests." });
  const end = Date.now() + (values.ask ? 30 : 10) * 60_000;
  let events = [];
  while (!events.some((e) => e.type === "turn.ended")) {
    if (Date.now() > end || app.exitCode !== null) throw new Error("The job did not finish.");
    await pause();
    events = (await api("/api/sessions/" + session.id)).events;
  }
  const result = events.findLast((e) => e.type === "result")?.data;
  console.log(`${result?.word ?? "NO RESULT"} (${connection}/${model}, ${Math.round(result?.seconds ?? 0)}s): ${result?.reason ?? result?.line ?? ""}`);
  if (values.ask) console.log(events.filter((e) => e.type === "message.delta" && e.data.role === "agent").map((e) => e.data.text).join(""));
  process.exitCode = result?.word === "VERIFIED" || (values.ask && ["CHECKED", "ANSWERED"].includes(result?.word)) ? 0 : 1;
} catch (err) {
  console.error(String(err.message || err));
  process.exitCode = 1;
} finally {
  cleanup();
}
