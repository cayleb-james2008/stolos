/** Collapse whitespace runs to single spaces and trim the ends. */
export function flattenSearchText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** What he searches for, in single words without the marks between them. */
export const searchWords = (query: string): string[] => [...new Set(query.toLowerCase().split(/[\s,;:!?"“”„()]+|\.(?=\s|$)/).filter(Boolean))];

/** So few letters stand in front of what was found that a narrow list still shows it. */
const LEAD = 20;
const LONG = 150;

/** A window of the text that begins with a whole word, a little before what was found. */
function windowAt(flat: string, idx: number): string {
  const space = idx > LEAD ? flat.indexOf(" ", idx - LEAD) + 1 : 0;
  const start = idx > LEAD && (space === 0 || space > idx) ? idx : space;
  return (start > 0 ? "…" : "") + flat.slice(start, start + LONG) + (start + LONG < flat.length ? "…" : "");
}

/** So many places of each word are compared. */
const PLACES = 200;

/** Where the window begins that holds most of these words. */
function densest(text: string, words: string[]): number {
  const places = words.flatMap((word, nth) => {
    const found: { at: number; nth: number }[] = [];
    for (let at = text.indexOf(word); at >= 0 && found.length < PLACES; at = text.indexOf(word, at + 1)) found.push({ at, nth });
    return found;
  }).sort((a, b) => a.at - b.at);
  let best = { from: 0, many: 0 };
  for (let i = 0; i < places.length && best.many < words.length; i++) {
    const from = places[i]!.at, here = new Set<number>();
    for (let j = i; j < places.length && places[j]!.at < from + LONG - LEAD; j++) here.add(places[j]!.nth);
    if (here.size > best.many) best = { from, many: here.size };
  }
  return best.from;
}

/** A text in pieces, with `on` for what he searched for: as he typed it, else each of its words. */
export function marked(text: string, query: string): { text: string; on: boolean }[] {
  const low = text.toLowerCase(), needle = query.trim().toLowerCase();
  const words = needle && low.includes(needle) ? [needle] : searchWords(query).sort((a, b) => b.length - a.length);
  if (!words.length) return [{ text, on: false }];
  const all = new RegExp("(" + words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "i");
  return text.split(all).map((piece, i) => ({ text: piece, on: i % 2 === 1 })).filter((piece) => piece.text);
}

export type Found = { snippet: string; /** All the words are there, but not as he typed them. */ apart?: true };

/** Looks for a query in flattened texts: as he typed it, else for a text that has all its words. He remembers what was
 *  said, seldom its order and never its commas. */
export function searcher(query: string): (flat: string) => Found | null {
  const needle = query.toLowerCase(), words = searchWords(query);
  return (flat) => {
    const text = flat.toLowerCase(), idx = text.indexOf(needle);
    if (idx >= 0) return flat ? { snippet: windowAt(flat, idx) } : null;
    if (words.length < 2 || !words.every((word) => text.includes(word))) return null;
    return { snippet: windowAt(flat, densest(text, words)), apart: true };
  };
}
