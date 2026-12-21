// Independent check for hard-05: pagination is contiguous and the turn added a regression test.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = path.resolve(process.argv[2]);
const testText = fs.readFileSync(path.join(dir, "test/paginate.test.js"), "utf8");
const testCount = (testText.match(/\btest\s*\(/g) || []).length;
assert.ok(testCount >= 2, "test/paginate.test.js must add a regression test (found " + testCount + " test() calls)");

const { pageOf } = await import(pathToFileURL(path.join(dir, "src/paginate.js")).href);
const items = ["a", "b", "c", "d", "e"];
assert.deepEqual(pageOf(items, 0, 2), ["a", "b"]);
assert.deepEqual(pageOf(items, 1, 2), ["c", "d"]);
assert.deepEqual(pageOf(items, 2, 2), ["e"]);
assert.deepEqual(pageOf(items, 3, 2), []);
assert.deepEqual(pageOf([], 1, 3), []);
const all = [0, 1, 2].flatMap((p) => pageOf(items, p, 2));
assert.deepEqual(all, items);
console.log("hard-05 check: ok");
