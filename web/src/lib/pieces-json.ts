// A forgiving JSON reader: comments, trailing commas, several values in a row, and text that is still being written.
export type Loose = { values: unknown[]; cut: boolean; bad: boolean };

const NONE: unique symbol = Symbol("none");
const MAX_DEPTH = 8;
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", '"': '"', "\\": "\\", "/": "/" };

export function parseLoose(src: string): Loose {
  let at = 0;
  let cut = false;

  const skip = (): void => {
    for (;;) {
      const c = src[at];
      if (c === " " || c === "\n" || c === "\t" || c === "\r" || c === ",") at++;
      else if (c === "/" && (src[at + 1] === "/" || at + 1 === src.length)) {
        const end = src.indexOf("\n", at);
        at = end < 0 ? src.length : end;
      } else if (c === "/" && src[at + 1] === "*") {
        const end = src.indexOf("*/", at + 2);
        if (end < 0) cut = true;
        at = end < 0 ? src.length : end + 2;
      } else return;
    }
  };
  const ran = (): typeof NONE => {
    cut = true;
    at = src.length;
    return NONE;
  };

  // A string, number or word counts only once it has ended: half a number is a wrong number.
  const string = (): string | typeof NONE => {
    let out = "";
    for (at++; at < src.length; at++) {
      const c = src[at];
      if (c === '"') {
        at++;
        return out;
      }
      if (c !== "\\") out += c;
      else if (src[at + 1] === "u") {
        const hex = src.slice(at + 2, at + 6);
        if (hex.length < 4) return ran();
        out += String.fromCharCode(parseInt(hex, 16) || 0);
        at += 5;
      } else out += ESCAPES[src[++at]] ?? src[at] ?? "";
    }
    return ran();
  };

  const value = (depth: number): unknown => {
    skip();
    if (at >= src.length) return ran();
    const c = src[at];
    if (c === '"') return string();
    if (c === "{" || c === "[") {
      if (depth >= MAX_DEPTH) throw new Error("too deep");
      return c === "{" ? object(depth + 1) : array(depth + 1);
    }
    const word = /[-+.\w]*/y;
    word.lastIndex = at;
    const text = word.exec(src)![0];
    at += text.length;
    if (at >= src.length) return ran();
    if (text === "true") return true;
    if (text === "false") return false;
    if (text === "null") return null;
    if (/^-?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(text)) return Number(text);
    throw new Error("unexpected " + (text || c));
  };

  const array = (depth: number): unknown[] => {
    const out: unknown[] = [];
    for (at++; ; ) {
      skip();
      if (src[at] === "]") {
        at++;
        return out;
      }
      const v = value(depth);
      if (v !== NONE) out.push(v);
      if (cut) return out;
    }
  };

  const object = (depth: number): Record<string, unknown> => {
    // No prototype: "__proto__" is only a name here.
    const out: Record<string, unknown> = Object.create(null);
    for (at++; ; ) {
      skip();
      if (src[at] === "}") {
        at++;
        return out;
      }
      if (at >= src.length) ran();
      else if (src[at] !== '"') throw new Error("a name was expected");
      if (cut) return out;
      const key = string();
      skip();
      if (key === NONE || at >= src.length) {
        ran();
        return out;
      }
      if (src[at++] !== ":") throw new Error("':' was expected");
      const v = value(depth);
      if (v !== NONE) out[key] = v;
      if (cut) return out;
    }
  };

  const values: unknown[] = [];
  try {
    for (skip(); at < src.length && values.length < 8; skip()) {
      if (src[at] !== "{" && src[at] !== "[") throw new Error("an object was expected");
      const v = value(0);
      if (v !== NONE) values.push(v);
    }
  } catch {
    return { values, cut, bad: true };
  }
  return { values, cut, bad: false };
}
