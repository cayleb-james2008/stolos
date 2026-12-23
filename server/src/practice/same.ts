// Two lessons on the same thing, and one line that holds both without saying the same thing twice.
const LINE_MAX = 240;
const STOP = new Set(["a", "an", "the", "and", "or", "to", "of", "in", "on", "at", "for", "is", "are", "be", "it", "this", "that", "with", "as", "by", "from", "not", "do", "does", "never", "always", "use", "using", "used", "write", "written"]);
const wordList = (text: string): string[] => {
  const all = text.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w));
  return all.length ? all : text.toLowerCase().split(/\s+/).filter(Boolean);
};
const words = (text: string): Set<string> => new Set(wordList(text));

export const sameThing = (a: string, b: string): boolean => {
  const na = a.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, " ").trim();
  const nb = b.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, " ").trim();
  if (!na || !nb) return false;
  if (na === nb) return true;
  if ((na.includes(nb) || nb.includes(na)) && Math.min(na.length, nb.length) >= 8) return true;
  const la = wordList(a);
  const lb = wordList(b);
  if (la.length >= 2 && lb.length >= 2 && la[0] === lb[0] && la[1] === lb[1]) return true;
  const wa = words(a);
  const wb = words(b);
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  const union = wa.size + wb.size - common;
  return union > 0 && common / union >= 0.5;
};

const clauses = (text: string): string[] => text.split(/\s*;\s*|(?<=\.)\s+|,\s+(?=[a-z])/).map((c) => c.trim()).filter(Boolean);

/** One better line that holds what both said, without saying the same thing twice. */
export function mergeText(a: string, b: string): string {
  if (a.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === b.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()) return a;
  const out: { text: string; words: Set<string> }[] = [];
  const seen = new Set<string>();
  for (const clause of [...clauses(a), ...clauses(b)]) {
    const w = words(clause);
    if (!w.size) continue;
    let covered = 0;
    for (const word of w) if (seen.has(word)) covered++;
    if (covered / w.size >= 0.7) continue;
    out.push({ text: clause, words: w });
    for (const word of w) seen.add(word);
  }
  if (!out.length) return a.length >= b.length ? a : b;
  const merged = out.map((c) => c.text).join("; ").slice(0, LINE_MAX);
  return (merged || (a.length >= b.length ? a : b)).slice(0, LINE_MAX);
}
