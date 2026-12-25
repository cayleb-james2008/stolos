// The whole app a second time, to click through, kill and start again. It never touches the installed one:
// its own data, notes and port, the free model, no practising.
//   npm run copy -- DIR     the same DIR again goes on with what is in it; Ctrl-C ends it
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const dir = process.argv[2] && path.resolve(process.argv[2]);
if (!dir) {
  console.error("Name a folder for it: npm run copy -- DIR");
  process.exit(1);
}
const rawModel = process.env.FLEET_IDE_MODEL || "";
const [connection, ...rest] = rawModel.split("/");
const model = rest.join("/");
const modelSetting = connection && model ? { model: { connection, model } } : {};
const data = path.join(dir, "data");
const notes = path.join(dir, "notes");
fs.mkdirSync(data, { recursive: true, mode: 0o700 });
fs.mkdirSync(notes, { recursive: true });
const state = path.join(data, "state.json");
// The notes folder is in the settings as well, so the launcher starts this copy just as safely.
if (!fs.existsSync(state)) fs.writeFileSync(state, JSON.stringify({ version: 1, projects: [], sessions: [], settings: { vaultPath: notes, ...modelSetting } }));

const free = (port) => new Promise((done) => {
  const probe = net.createServer().once("error", () => done(false)).listen(port, "127.0.0.1", () => probe.close(() => done(true)));
});
let port = Number(process.env.FLEET_IDE_PORT || 4797);
// Another chat may have a copy of its own open.
while (!process.env.FLEET_IDE_PORT && !(await free(port))) port++;
const app = spawn(process.execPath, [path.join(import.meta.dirname, "../server/src/main.ts")], {
  // His key is looked up as the installed app saved it; the app reads it, this script never does.
  env: { FLEET_IDE_KEY_STORE: path.join(os.homedir(), ".local/share/fleet-ide"), ...process.env, FLEET_IDE_PORT: String(port), FLEET_IDE_DATA: data, FLEET_IDE_VAULT: notes, FLEET_IDE_PRACTICE_MS: "0" },
  stdio: "inherit",
});
console.log("Process " + app.pid + ", http://127.0.0.1:" + port + "/ (run npm run build first to see the newest screen)");
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => app.kill("SIGTERM"));
app.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
