// The newest words of a reply are paler than the rest for a moment, like ink that is still wet. They are marked from
// outside, with the browser's highlights, so nothing in the text itself is touched. The colours are in motion.css.
const DRIES: Array<[string, number]> = [["ink-wet", 70], ["ink-damp", 140], ["ink-drying", 210]];

/** The place so many characters before the end of what an element says. */
function fromEnd(root: Node, count: number): [Node, number] {
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = texts.lastChild();
  let left = count;
  while (node) {
    const long = node.nodeValue!.length;
    if (left <= long) return [node, long - left];
    left -= long;
    const before = texts.previousNode();
    if (!before) return [node, 0];
    node = before;
  }
  return [root, 0];
}

export class Ink {
  private length = 0;
  /** From which character on the words are this young. */
  private marks: Array<{ from: number; at: number }> = [];
  private painted = "";

  /** Notes what has been added since the last look. */
  grew(root: Element, now: number): void {
    const length = root.textContent!.length;
    if (length > this.length) this.marks.push({ from: this.length, at: now });
    this.length = length;
  }

  /** Marks the words by age. False once all of them are dry. */
  paint(root: Element, now: number): boolean {
    this.marks = this.marks.filter((m) => now - m.at < DRIES.at(-1)![1]);
    const starts = DRIES.map(([, age]) => this.marks.find((m) => now - m.at < age)?.from ?? this.length);
    // Marking costs a repaint, and most frames change nothing.
    const look = starts.join() + "," + this.length;
    if (look === this.painted) return this.marks.length > 0;
    this.painted = look;
    let until = this.length;
    for (const [i, [name]] of DRIES.entries()) {
      const from = starts[i]!;
      if (from < until) {
        const [a, b] = [fromEnd(root, this.length - from), fromEnd(root, this.length - until)];
        CSS.highlights.set(name, new Highlight(new StaticRange({ startContainer: a[0], startOffset: a[1], endContainer: b[0], endOffset: b[1] })));
      } else CSS.highlights.delete(name);
      until = Math.min(until, from);
    }
    return this.marks.length > 0;
  }

  clear(): void {
    for (const [name] of DRIES) CSS.highlights.delete(name);
  }
}