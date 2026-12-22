// git compares file times by the second; this forces the case that falls in that gap.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { setup } from "./snapshots-kit.ts";

test("a rewrite in the same second is seen, with equal size and time, though the index is from a later second", async (t) => {
  const { dir, snaps } = setup(t);
  const file = path.join(dir, "gap.txt");
  const second = () => Math.floor(Date.now() / 1000);
  for (let attempt = 0; ; attempt++) {
    while (Date.now() % 1000 > 100) await new Promise((done) => setTimeout(done, 20));
    const now = second();
    // An mtime from the second before: the index written now does not count the entry as racy.
    const write = (text: string) => {
      fs.writeFileSync(file, text);
      fs.utimesSync(file, now - 1, now - 1);
    };
    write("aaaa" + attempt);
    const first = (await snaps.take(dir)).tree;
    write("bbbb" + attempt);
    const rewritten = second() === now;
    const after = await snaps.take(dir);
    if (!rewritten) {
      assert.ok(attempt < 5, "the machine is too slow to fit a take in one second");
      continue;
    }
    assert.notEqual(after.tree, first);
    assert.equal((await snaps.file(dir, after.tree, "gap.txt"))?.toString(), "bbbb" + attempt);
    return;
  }
});
