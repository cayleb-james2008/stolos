// When a request asks for private data files or a blocked secret path, the agent tightens existing files and
// folders on every path, catches permission errors while tightening, and blocks only the named secret store.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("the instructions tighten existing files and folders and keep tightening best effort", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /files or folders to be private or locked to one person/i);
  assert.match(step2, /modes such as 0700 and 0600/i);
  assert.match(step2, /tighten every existing file and folder too, not only new ones/i);
  assert.match(step2, /a mode given at creation does nothing to an old file/i);
  assert.match(step2, /chmod an existing file when it is written or appended on every path/i);
  assert.match(step2, /an existing folder when it is opened/i);
  assert.match(step2, /create each private file yourself with its 0600 mode before another program writes it/i);
  assert.match(step2, /open an engine log file empty with 0600 first/i);
  assert.match(step2, /a chmod alone does not create a missing file/i);
  assert.match(step2, /make tightening best effort/i);
  assert.match(step2, /permission error while tightening is caught and does not stop startup or logging/i);
});

test("the instructions block the exact named secret store and not look-alike paths", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /block a secret folder or path/i);
  assert.match(step2, /block that exact named sequence and the files under it/i);
  assert.match(step2, /leave ordinary paths that only share part of the name readable/i);
  assert.match(step2, /config\/gh\/hosts\.yml/);
});

test("the reminder beside every message repeats the tightening and secret-store rules", () => {
  assert.match(REMINDER, /private files and folders \(0700 and 0600\)/i);
  assert.match(REMINDER, /tighten existing files and folders too, not only new ones/i);
  assert.match(REMINDER, /chmod an existing file on every write and append path and an existing folder on open/i);
  assert.match(REMINDER, /create each private file yourself with its 0600 mode before another program can make it/i);
  assert.match(REMINDER, /open an engine log file empty with 0600 first/i);
  assert.match(REMINDER, /a chmod alone does not create a missing file/i);
  assert.match(REMINDER, /catch a permission error while tightening so it never stops startup or logging/i);
  assert.match(REMINDER, /block that exact named store and files under it/i);
  assert.match(REMINDER, /not ordinary paths that only share part of the name/i);
  assert.match(REMINDER, /app\/gh\/hosts\.yml/);
});
