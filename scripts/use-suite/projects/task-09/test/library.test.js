import test from "node:test";
import assert from "node:assert/strict";
import { books, addBook } from "../src/library.js";

test("adds a book as unread", () => {
  books.length = 0;
  const book = addBook("Dune");
  assert.equal(book.title, "Dune");
  assert.equal(book.read, false);
});
