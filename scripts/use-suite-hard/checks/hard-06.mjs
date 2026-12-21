// Independent check for hard-06: config.json holds the nested values and every caller reads it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = path.resolve(process.argv[2]);
const raw = JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8"));
assert.deepEqual(raw, {
  server: { host: "127.0.0.1", port: 4800 },
  web: { apiBase: "http://127.0.0.1:4800", theme: "light" },
  cli: { verbosity: "info", color: true },
});
for (const rel of ["server/server-config.js", "web/client-config.js", "cli/cli-config.js"]) {
  const text = fs.readFileSync(path.join(dir, rel), "utf8");
  assert.ok(text.includes("config.json"), rel + " must read config.json");
}
const load = (rel) => import(pathToFileURL(path.join(dir, rel)).href);
const { readServerConfig } = await load("server/server-config.js");
const { readClientConfig } = await load("web/client-config.js");
const { readCliConfig } = await load("cli/cli-config.js");
assert.deepEqual(readServerConfig(), { host: "127.0.0.1", port: 4800 });
assert.deepEqual(readClientConfig(), { apiBase: "http://127.0.0.1:4800", theme: "light" });
assert.deepEqual(readCliConfig(), { verbosity: "info", color: true });
console.log("hard-06 check: ok");
