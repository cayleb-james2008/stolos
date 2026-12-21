export const books = [];

export function addBook(title) {
  books.push({ title, read: false });
  return books[books.length - 1];
}
