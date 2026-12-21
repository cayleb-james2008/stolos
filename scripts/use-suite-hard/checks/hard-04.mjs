// Independent check for hard-04: clip is fully renamed to bookmark in code, tests and docs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = path.resolve(process.argv[2]);
const trees = ["shared", "server", "web", "test", "docs"];
const leftovers = [];
function walk(rel) {
  const abs = path.join(dir, rel);
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const child = path.join(rel, entry.name);
    if (entry.isDirectory()) walk(child);
    else if (entry.isFile()) {
      const text = fs.readFileSync(path.join(dir, child), "utf8");
      if (/clip/i.test(text)) leftovers.push(child);
    }
  }
}
for (const tree of trees) walk(tree);
assert.deepEqual(leftovers, [], "old clip concept still appears in: " + leftovers.join(", "));

const load = (rel) => import(pathToFileURL(path.join(dir, rel)).href);
const routes = await load("server/routes.ts");
const client = await load("web/client.ts");
routes.resetBookmarks();
assert.deepEqual(routes.listBookmarks(), []);
const saved = routes.saveBookmark({ url: "https://example.com", title: "Example" });
assert.equal(saved.id, "bookmark-1");
assert.equal(saved.url, "https://example.com");
assert.equal(routes.listBookmarks().length, 1);
assert.equal(client.bookmarkEndpoint(saved.id), "/api/bookmarks/bookmark-1");

let seen = null;
const transport = async (method, url, body) => {
  seen = { method, url, body };
  return saved;
};
await client.fetchBookmark(transport, "bookmark-1");
assert.deepEqual(seen, { method: "GET", url: "/api/bookmarks/bookmark-1", body: undefined });
const created = await client.createBookmark(transport, { url: "https://two.example", title: "Two" });
assert.equal(created.id, "bookmark-1");
assert.deepEqual(seen, { method: "POST", url: "/api/bookmarks", body: { url: "https://two.example", title: "Two" } });
console.log("hard-04 check: ok");
