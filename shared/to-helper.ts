// "to NAME: words": which helper of a run he means. The server and the screen read it the same way.
const plain = (name: string): string => name.toLowerCase().replace(/[-_\s]+/g, " ").trim();

/** A helper's own name may hold a colon ("Prices: cheapest egg"). He may say all of it, or only what stands before that
 *  colon. Of two with one name the newest is meant. Null when it is for none of them. */
export function toHelper<H extends { name: string }>(helpers: H[], message: string): { helper: H; said: string; words: string } | null {
  const rest = /^to\s+(\S[\s\S]*)$/i.exec(message.trim())?.[1];
  if (!rest) return null;
  const ends = [...rest.split("\n", 1)[0]!.slice(0, 120).matchAll(/:/g)].map((colon) => colon.index).reverse();
  for (const name of [(h: H) => h.name, (h: H) => h.name.split(":")[0]!]) {
    for (const at of ends) {
      const [said, words] = [rest.slice(0, at), rest.slice(at + 1).trim()];
      const helper = words && helpers.findLast((h) => plain(name(h)) === plain(said));
      if (helper) return { helper, said, words };
    }
  }
  return null;
}