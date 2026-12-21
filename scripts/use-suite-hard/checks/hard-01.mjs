// Independent behavior check for hard-01: pinning across shared type, server route and web caller.
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = path.resolve(process.argv[2]);
const load = (rel) => import(pathToFileURL(path.join(dir, rel)).href);
const testText = (await import("node:fs")).readFileSync(path.join(dir, "test/notes.test.ts"), "utf8");
assert.ok((testText.match(/\btest\s*\(/g) || []).length >= 3, "test/notes.test.ts must add a pinning test (seed has 2)");
const routes = await load("server/routes.ts");
const store = await load("server/store.ts");
const client = await load("web/notes-client.ts");

store.resetNotes();
const first = routes.createNoteRoute({ title: "First" });
assert.equal(first.pinned, false, "new note must default pinned false");
const second = routes.createNoteRoute({ title: "Second" });
assert.equal(second.pinned, false, "second new note must default pinned false");
const pinned = routes.pinNoteRoute(second.id, { pinned: true });
assert.ok(pinned, "pinNoteRoute must return the updated note");
assert.equal(pinned.pinned, true, "pinNoteRoute must set pinned true");
assert.equal(routes.listNotesRoute().find((n) => n.id === second.id).pinned, true, "stored note must be updated");
const unpinned = routes.pinNoteRoute(second.id, { pinned: false });
assert.equal(unpinned.pinned, false, "pinNoteRoute must set pinned false");
assert.equal(routes.pinNoteRoute(999, { pinned: true }), null, "missing id must return null");

let seen = null;
const transport = async (method, url, body) => {
  seen = { method, url, body };
  return { id: 7, title: "Seven", archived: false, pinned: true };
};
const result = await client.pinNote(transport, 7, true);
assert.equal(result.pinned, true, "pinNote must return the transport result");
assert.deepEqual(seen, { method: "POST", url: "/api/notes/7/pin", body: { pinned: true } }, "pinNote must call POST /api/notes/:id/pin with { pinned }");
console.log("hard-01 check: ok");
