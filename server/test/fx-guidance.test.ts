import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repo = path.resolve(import.meta.dirname, "../..");
const startPlatePath = path.join(repo, "web/src/ide/StartPlate.tsx");
const responsibility =
  "Stolos checks that the `fx` binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run fails with the `fx` login error.";

function flat(text: string): string {
  return text.replace(/\s+/g, " ");
}

function renderedText(tsx: string): string {
  return flat(tsx.replace(/<[^>]+>/g, ""));
}

test("start page states that login belongs to fx and a logged-out fx fails at run time", () => {
  const startPlate = renderedText(fs.readFileSync(startPlatePath, "utf8").replace(/`/g, ""));
  assert.ok(
    startPlate.includes(responsibility.replace(/`/g, "")),
    "StartPlate shows the fx binary-check and login-responsibility sentence",
  );
});

test("start page shows the fx binary warning only when fx.ready is false and keeps the login note neutral", () => {
  const source = fs.readFileSync(startPlatePath, "utf8");
  const gateStart = source.indexOf("{state.fx.ready === false ? (");
  assert.ok(gateStart >= 0, "StartPlate warning is gated by state.fx.ready === false");
  const gateEnd = source.indexOf(") : null}", gateStart);
  assert.ok(gateEnd > gateStart, "StartPlate warning gate closes");
  const warning = renderedText(source.slice(gateStart, gateEnd));
  assert.match(warning, /was not found or is not executable/);
  assert.match(warning, /Install fx, then restart Fleet IDE/);
  assert.doesNotMatch(warning, /fx login codex|login belongs/i, "warning does not claim to check or fix login");
  const neutral = source.slice(gateEnd);
  assert.ok(
    renderedText(neutral.replace(/`/g, "")).includes(responsibility.replace(/`/g, "")),
    "responsibility sentence is a separate neutral line outside the ready=false warning gate",
  );
});
