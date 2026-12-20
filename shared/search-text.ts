/** Collapse whitespace runs to single spaces and trim the ends. */
export function flattenSearchText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Find a lowercase needle in flattened text and return a 150-char window with 48 chars of lead context. */
export function searchSnippet(flat: string, needle: string): string | null {
  if (!flat) return null;
  const idx = flat.toLowerCase().indexOf(needle);
  if (idx < 0) return null;
  const start = Math.max(0, idx - 48);
  return (start > 0 ? "…" : "") + flat.slice(start, start + 150) + (start + 150 < flat.length ? "…" : "");
}
