// One-letter typo correction for picker query words.
const typoCache = new Map<string, string>();
/** True when two words differ by one letter, one extra letter, or two swapped letters. */
function oneTypo(a: string, b: string): boolean {
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (la === lb) {
    const diff: number[] = [];
    for (let i = 0; i < la; i++) if (a[i] !== b[i]) { diff.push(i); if (diff.length > 2) return false; }
    if (diff.length === 1) return true;
    return diff.length === 2 && diff[1] === diff[0]! + 1 && a[diff[0]!] === b[diff[1]!] && a[diff[1]!] === b[diff[0]!];
  }
  const [short, long] = la < lb ? [a, b] : [b, a];
  let i = 0, j = 0, skips = 0;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) { i++; j++; continue; }
    if (++skips > 1) return false;
    j++;
  }
  return true;
}
/** A word with no concept of its own that is one typo away from a concept word is read as that word. */
export function makeTypoFixer(conceptWords: string[], hasConcept: (tok: string) => boolean): (tok: string) => string {
  return (tok) => {
    if (tok.length < 4 || hasConcept(tok)) return tok;
    let hit = typoCache.get(tok);
    if (hit !== undefined) return hit;
    hit = tok;
    for (const key of conceptWords) {
      if (Math.abs(key.length - tok.length) > 1 || key[0] !== tok[0]) continue;
      if (oneTypo(tok, key)) { hit = key; break; }
    }
    typoCache.set(tok, hit);
    return hit;
  };
}
