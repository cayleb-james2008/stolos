// How much of a reply that is still being written can be shown: whole words, and never a mark without its meaning. A bold
// phrase is bold from its first word on; a link, a table row and a lone "-" wait until it is clear what they are.
// Between two underscores, one inside a word is part of the word. md-inline.tsx draws by the same rule.
const MARK = /(`+)(?!`)[^\n]*?[^`]\1(?!`)|\*\*[^*\n]+\*\*|(?<!\w)__(?:[^_\n]|(?<=[^\W_])_(?=[^\W_]))+__(?!\w)|~~[^~\n]+~~|(?<![\w*])\*[^*\s][^*\n]*\*|(?<!\w)_(?=[^_\s])(?:[^_\n]|(?<=[^\W_])_(?=[^\W_]))+_(?!\w)|!?\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/[^\s<>]+/g;
const BEGUN = /(?:^|[\s("'])(\*\*|__|~~|`|\*|_)(?=[^\s*_`~])[^\n]*$/;
const LINK_BEGUN = /!?\[[^\]\n]*(\](\([^)\n]*)?)?$/;
const ONLY_A_MARK = /^\s*(#{1,6}|[-*+]|\d+[.)]?|>|`{1,2}|-{2,}|\*{2,}|_{2,})\s*$/;
const ROW = /^\s*\|/;

/** The end of the last whole word at or before a place. A long run without spaces is cut where it is. */
function wordEnd(text: string, at: number): number {
  if (/\s/.test(text[at]!)) return at;
  const word = /\S*$/.exec(text.slice(0, at))![0].length;
  return word > 24 ? at : at - word;
}

/** Where to stop in a table: after its last whole row, or before it while the line under its head is missing. */
function wholeRows(text: string, from: number): number {
  let [start, rows] = [from, 0];
  while (start > 0) {
    const before = start > 1 ? text.lastIndexOf("\n", start - 2) + 1 : 0;
    if (!ROW.test(text.slice(before, start))) break;
    [start, rows] = [before, rows + 1];
  }
  return rows >= 2 ? from : start;
}

/** The text up to a place, as it can be shown while the rest is on its way. */
export function written(text: string, place: number): string {
  if (place >= text.length) return text;
  const at = wordEnd(text, Math.max(0, place));
  const from = text.lastIndexOf("\n", at - 1) + 1;
  const last = text.indexOf("\n", at) < 0;
  const line = text.slice(from, last ? undefined : text.indexOf("\n", at));
  const here = at - from;
  const upTo = (n: number) => text.slice(0, from + n);
  // In a block of code every sign is itself.
  if ((text.slice(0, from).match(/^[ \t]*`{3,}/gm)?.length ?? 0) % 2) return upTo(here);
  if (ONLY_A_MARK.test(line.slice(0, here))) return upTo(0);
  if (ROW.test(line)) return text.slice(0, wholeRows(text, from));

  /** Cut inside a marked stretch: what is there of it, with its end put to it. */
  const inside = (start: number, token: string): string => {
    const mark = /^(`+|\*\*|__|~~|\*|_)/.exec(token)?.[0];
    const words = mark && line.slice(start + mark.length, here).trimEnd();
    if (!words) return upTo(start);
    // Code that began in the middle of it has its end put to it too.
    const code = !mark.startsWith("`") && words.split("`").length % 2 === 0 ? "`" : "";
    return upTo(start) + mark + words + code + mark;
  };
  let after = 0;
  for (const m of line.matchAll(MARK)) {
    if (here <= m.index) return upTo(here);
    after = m.index + m[0].length;
    if (here < after) return inside(m.index, m[0]);
  }
  // Begun, and its end is not even here yet.
  if (!last) return upTo(here);
  const rest = line.slice(after);
  const link = LINK_BEGUN.exec(rest);
  if (link && here > after + link.index && rest.length - link.index < 300) return upTo(after + link.index);
  const begun = BEGUN.exec(rest);
  const start = begun ? after + begun.index + begun[0].indexOf(begun[1]!) : here;
  return here > start && here - start < 160 ? inside(start, begun![1]!) : upTo(here);
}