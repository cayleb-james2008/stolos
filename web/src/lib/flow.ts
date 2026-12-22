// How much of a reply that is still being written can be shown: whole words, and never a mark without its meaning. A bold
// phrase is bold from its first word on; a link, a table row and a lone "-" wait until it is clear what they are.
// Between two underscores, one inside a word is part of the word. md-inline.tsx draws by the same rule.
const MARK = /(`+)(?!`)[^\n]*?[^`]\1(?!`)|\*\*(?:[^*\n]|\*(?!\*)[^*\n]+\*)+\*\*|(?<!\w)__(?:[^_\n]|(?<=[^\W_])_(?=[^\W_]))+__(?!\w)|~~[^~\n]+~~|(?<![\w*])\*[^*\s][^*\n]*\*|(?<!\w)_(?=[^_\s])(?:[^_\n]|(?<=[^\W_])_(?=[^\W_]))+_(?!\w)|!?\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/[^\s<>]+/g;
// A mark may be followed by another one: "**__a", "***a".
const BEGUN = /(?:^|[\s("'])(\*\*(?=\*?[^\s*])|__(?=[^\s_])|~~(?=[^\s~])|`(?=[^\s`])|\*(?=[^\s*])|_(?=[^\s_]))[^\n]*$/;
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
    if (!mark) return upTo(start);
    const [first, end] = [start + mark.length, token.endsWith(mark) && token !== mark ? start + token.length - mark.length : undefined];
    // A mark that began in the middle of it has its end put to it too. In code every sign is itself.
    const words = (mark.startsWith("`") ? line.slice(first, here) : written(line.slice(first, end), here - first)).trimEnd();
    return words ? upTo(start) + mark + words + mark : upTo(start);
  };
  // From left to right: what is there from its mark to its end, and in the last line what has begun and has no end yet.
  for (let after = 0; ; ) {
    MARK.lastIndex = after;
    const whole = MARK.exec(line);
    const rest = last ? line.slice(after) : "";
    const [link, begun] = [LINK_BEGUN.exec(rest), BEGUN.exec(rest)];
    const next = whole?.index ?? Infinity;
    const linked = link && rest.length - link.index < 300 ? after + link.index : Infinity;
    const start = begun ? after + begun.index + begun[0].indexOf(begun[1]!) : Infinity;
    if (here <= Math.min(next, linked, start)) return upTo(here);
    if (linked < Math.min(next, start)) return upTo(linked);
    if (next <= start) {
      after = next + whole![0].length;
      if (here < after) return inside(next, whole![0]);
    } else if (here - start < 160) return inside(start, begun![1]!);
    // So long without an end: it is only a sign.
    else after = start + begun![1]!.length;
  }
}