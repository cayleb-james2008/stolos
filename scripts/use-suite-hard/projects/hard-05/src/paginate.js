export function pageOf(items, page, pageSize = 10) {
  const start = page * pageSize + (page > 0 ? 1 : 0);
  return items.slice(start, start + pageSize);
}
