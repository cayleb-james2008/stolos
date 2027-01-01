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

function nearest(text: string, word: string, at: number): number {
  const before = text.lastIndexOf(word, at), after = text.indexOf(word, at);
  return before < 0 || (after >= 0 && after - at < at - before) ? after : before;
}

/** So many places are compared for where the words stand closest together. */
const PLACES = 50;

export type Found = { snippet: string; /** All the words are there, but not as he typed them. */ apart?: true };

/** Looks for a query in flattened texts: as he typed it, else for a text that has all its words. He remembers what was
 *  said, seldom its order and never its commas. */
export function searcher(query: string): (flat: string) => Found | null {
  const needle = query.toLowerCase(), words = searchWords(query).sort((a, b) => b.length - a.length), [rare] = words;
  return (flat) => {
    const text = flat.toLowerCase(), idx = text.indexOf(needle);
    if (idx >= 0) return flat ? { snippet: windowAt(flat, idx) } : null;
    if (words.length < 2 || !words.every((word) => text.includes(word))) return null;
    let best = { from: 0, span: Infinity };
    for (let at = text.indexOf(rare!), n = 0; at >= 0 && n < PLACES; at = text.indexOf(rare!, at + 1), n++) {
      const places = words.map((word) => nearest(text, word, at)), from = Math.min(...places), span = Math.max(...places) - from;
      if (span < best.span) best = { from, span };
    }
    return { snippet: windowAt(flat, best.from), apart: true };
  };
}
