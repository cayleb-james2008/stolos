import test from "node:test";
import assert from "node:assert/strict";
import { createNoteRoute, listNotesRoute } from "../server/routes.ts";
import { resetNotes } from "../server/store.ts";

test("creates a note that is not archived", () => {
  resetNotes();
  const note = createNoteRoute({ title: "Buy milk" });
  assert.equal(note.id, 1);
  assert.equal(note.title, "Buy milk");
  assert.equal(note.archived, false);
});

test("lists created notes", () => {
  resetNotes();
  createNoteRoute({ title: "First" });
  createNoteRoute({ title: "Second" });
  const all = listNotesRoute();
  assert.equal(all.length, 2);
  assert.equal(all[1].title, "Second");
});
