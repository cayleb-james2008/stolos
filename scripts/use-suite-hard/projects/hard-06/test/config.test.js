import test from "node:test";
import assert from "node:assert/strict";
import { readServerConfig } from "../server/server-config.js";
import { readClientConfig } from "../web/client-config.js";
import { readCliConfig } from "../cli/cli-config.js";

test("reads the server config", () => {
  assert.deepEqual(readServerConfig(), { host: "127.0.0.1", port: 4800 });
});

test("reads the web client config", () => {
  assert.deepEqual(readClientConfig(), { apiBase: "http://127.0.0.1:4800", theme: "light" });
});

test("reads the cli config", () => {
  assert.deepEqual(readCliConfig(), { verbosity: "info", color: true });
});
