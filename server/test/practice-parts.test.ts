// The parts that need no run: finding a correction, reading the coach, and staging a copy.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { find } from "../src/practice/find.ts";
import { readAnswer } from "../src/practice/coach.ts";
import { judgePrompt, readVerdict } from "../src/practice/judge.ts";
import { stage, TooBig } from "../src/practice/stage.ts";
import { Snapshots } from "../src/snapshots.ts";
import { ENV_NAMES, KEY_NAMES } from "./secret-names.ts";
import type { FleetEvent } from "../src/types.ts";

type Turn = { say?: string; files?: string[]; stop?: string; images?: boolean };
const events = (...turns: Turn[]): FleetEvent[] => {
  let seq = 0;
  const ev = (type: string, data: Record<string, unknown>) => ({ seq: ++seq, at: seq, type, data });
  return turns.flatMap((t, i) => {
    const turnId = "t" + i;
    return [
      ev("user.message", { text: t.say ?? "message " + i, turnId, ...(t.images ? { images: [{}] } : {}) }),
      ev("message.delta", { role: "agent", text: "did " + i }),
      ...(t.files ? [ev("changes", { turnId, from: "from" + i, to: "to" + i, files: t.files.map((p) => ({ path: p })) })] : []),
      ev("turn.ended", { turnId, stopReason: t.stop ?? "end_turn" }),
    ];
  });
};

test("a candidate needs a first turn and a later one that changed files and ended normally", () => {
  const found = find(events({ say: "do it", files: ["a"] }, { say: "why?" }, { say: "no, like this", files: ["b"] }));
  assert.deepEqual(found, {
    kind: "correction", turn: 1,
    asked: "do it", reply: "did 0", before: "from0", firstEnd: "to0", after: "to2",
    later: [
      { n: 2, said: "why?", files: [], from: "to0", to: "to0", reply: "did 1" },
      { n: 3, said: "no, like this", files: ["b"], from: "from2", to: "to2", reply: "did 2" },
    ],
    // Event times are 1, 2, 3 and 4 here, in thousandths.
    seconds: 0.003,
  });
  assert.equal(find(events({ files: ["a"] })), null, "only one turn");
  assert.equal(find(events({}, { files: ["b"] })), null, "the first changed nothing");
  assert.equal(find(events({ files: ["a"] }, {})), null, "nothing changed later");
  assert.equal(find(events({ files: ["a"], stop: "cancelled" }, { files: ["b"] })), null, "the first was stopped");
  assert.equal(find(events({ files: ["a"] }, { files: ["b"], stop: "error" })), null);
  assert.equal(find(events({ say: "/compact", files: ["a"] }, { files: ["b"] })), null);
  assert.equal(find(events({ images: true, files: ["a"] }, { files: ["b"] })), null);
  assert.equal(find(events({ say: "x".repeat(6001), files: ["a"] }, { files: ["b"] })), null);
});

test("a turn he undid still counts as one that changed files", () => {
  const log = events({ files: ["a"] }, { files: ["b"] });
  log.push({ seq: 99, at: 99, type: "result", data: { turnId: "t0", undo: { ready: false, done: { restored: ["a"] } } } });
  assert.equal(find(log)?.before, "from0");
});

test("the judge is not told why it is asked", () => {
  const prompt = judgePrompt({ message: "do it", must: "it is done", reply: "done", base: "" }, "a (changed)");
  assert.doesNotMatch(prompt, /practi|rule|learned|correct/i);
});

test("the coach's answer is taken only when it is as asked", () => {
  const later = [{ n: 2, said: "", files: [], from: "", to: "", reply: "" }];
  const good = { rule: "Say it plainly", general: false, corrections: [2], must: "It is said plainly" };
  const read = (value: unknown) => readAnswer("Here.\n```json\n" + JSON.stringify(value) + "\n```", later);
  assert.deepEqual(read(good), { ...good, form: "lesson" });
  assert.deepEqual(read({ ...good, form: "check", formText: "grep -q x a" }), { ...good, form: "check", formText: "grep -q x a" });
  assert.equal(read({ ...good, form: "check" })?.form, "lesson", "a form without its text stays a lesson");
  assert.equal(read({ ...good, form: "other", formText: "do it" })?.form, "lesson");
  assert.equal(read({ ...good, form: "check", formText: "true; rm -rf /" })?.form, "lesson");
  assert.equal(read({ rule: null }), null);
  for (const part of ["rule", "must"]) {
    assert.equal(read({ ...good, [part]: "two\nlines" }), null);
    assert.equal(read({ ...good, [part]: "x".repeat(241) }), null);
    assert.equal(read({ ...good, [part]: undefined }), null);
  }
  assert.equal(read({ ...good, corrections: [1] }), null);
  assert.equal(readAnswer("no json here", later), null);
  assert.equal(readVerdict('```json\n{"meets": false, "why": "no"}\n```'), false);
  assert.equal(readVerdict('{"meets": "yes"}'), null);
  assert.equal(readVerdict("it does"), null);
});

/** Everything in a folder, to the byte. */
function fingerprint(root: string): string {
  const hash = crypto.createHash("sha256");
  for (const name of fs.readdirSync(root, { recursive: true }).map(String).sort()) {
    const full = path.join(root, name);
    const stat = fs.lstatSync(full);
    hash.update(name + "\0" + stat.mode + "\0");
    if (stat.isSymbolicLink()) hash.update(fs.readlinkSync(full));
    else if (stat.isFile()) hash.update(fs.readFileSync(full));
  }
  return hash.digest("hex");
}

test("a copy holds the chosen state, ignored folders and links, never a secret, and leaves the project alone", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stage-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, "p");
  const put = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  };
  put("a.txt", "first");
  put("gone-later.txt", "there before");
  put(".gitignore", "node_modules/\n");
  put("node_modules/dep/index.js", "dep");
  fs.symlinkSync("a.txt", path.join(project, "link"));
  const secrets = [...ENV_NAMES, ...KEY_NAMES, "secrets/token.txt"];
  for (const name of secrets) put(name, "fake");
  execFileSync("git", ["init", "-q"], { cwd: project });
  execFileSync("mkfifo", [path.join(project, "pipe")]);
  const snapshots = new Snapshots(path.join(root, "d"));
  const { tree } = await snapshots.take(project);
  put("a.txt", "second");
  put("new-later.txt", "added after");
  fs.rmSync(path.join(project, "gone-later.txt"));
  const before = fingerprint(project);

  const signal = new AbortController().signal;
  const dest = path.join(root, "copy", "p");
  await stage({ source: project, tree, dest, snapshots, signal });
  const read = (file: string) => fs.readFileSync(path.join(dest, file), "utf8");
  assert.equal(read("a.txt"), "first");
  assert.equal(read("gone-later.txt"), "there before");
  assert.ok(!fs.existsSync(path.join(dest, "new-later.txt")));
  assert.equal(read("node_modules/dep/index.js"), "dep");
  assert.equal(fs.readlinkSync(path.join(dest, "link")), "a.txt");
  for (const name of [...secrets, "pipe"]) assert.equal(fs.lstatSync(path.join(dest, name), { throwIfNoEntry: false }), undefined, name);
  // A history of its own that begins here: nothing from later can be looked up.
  assert.equal(execFileSync("git", ["log", "--format=%s"], { cwd: dest, encoding: "utf8" }), "Before practice\n");
  fs.writeFileSync(path.join(dest, "a.txt"), "practised");
  assert.equal(fingerprint(project), before);

  for (const limits of [{ files: 1, bytes: 1e9 }, { files: 1000, bytes: 3 }]) {
    await assert.rejects(stage({ source: project, tree, dest: path.join(root, "big" + limits.files), snapshots, signal, limits }), TooBig);
  }
  await assert.rejects(stage({ source: project, tree, dest: path.join(root, "stopped"), snapshots, signal: AbortSignal.abort() }));
});

test("a git worktree is copied too, with the ignore list it shares", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stage-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const [main, tree] = [path.join(root, "main"), path.join(root, "tree")];
  fs.mkdirSync(main);
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
  git(main, "init", "-q");
  git(main, "commit", "-q", "--allow-empty", "-m", "one");
  git(main, "worktree", "add", "-q", "--detach", tree);
  fs.mkdirSync(path.join(main, ".git", "info"), { recursive: true });
  fs.writeFileSync(path.join(main, ".git", "info", "exclude"), "private.log\n");
  fs.writeFileSync(path.join(tree, "a.txt"), "a");
  fs.writeFileSync(path.join(tree, "private.log"), "his");
  const snapshots = new Snapshots(path.join(root, "d"));
  const dest = path.join(root, "copy", "p");
  await stage({ source: tree, tree: (await snapshots.take(tree)).tree, dest, snapshots, signal: new AbortController().signal });
  assert.equal(git(dest, "ls-files"), "a.txt\n");
  assert.equal(git(dest, "status", "--short"), "");
});
