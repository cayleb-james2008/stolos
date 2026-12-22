// Marks inside a line. A picture here is a link: project pictures on their own line are drawn by markdown.tsx.
import React from "react";

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|((?<!\w)__[^_]+__(?!\w))|(\*[^*\n]+\*)|((?<!\w)_[^_\n]+_(?!\w))|(!\[[^\]]*\]\((?:<[^>\n]+>|[^)\s]+)\))|(\[[^\]]+\]\((?:https?:\/\/[^)\s]+|#[^)\s]*)\))|(~~[^~]+~~)/;

const link = (href: string, text: string, key: string) => (
  <a key={key} href={href} target="_blank" rel="noreferrer noopener">
    {text}
  </a>
);

export function inline(text: string, key: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let rest = text;
  let i = 0;
  while (rest.length) {
    const m = INLINE.exec(rest);
    if (!m) {
      nodes.push(rest);
      break;
    }
    if (m.index > 0) nodes.push(rest.slice(0, m.index));
    const tok = m[0];
    const k = key + "-" + i++;
    if (tok.startsWith("`")) nodes.push(<code key={k}>{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("**") || tok.startsWith("__")) nodes.push(<strong key={k}>{inline(tok.slice(2, -2), k)}</strong>);
    else if (tok.startsWith("~~")) nodes.push(<s key={k}>{tok.slice(2, -2)}</s>);
    else if (tok.startsWith("*") || tok.startsWith("_")) nodes.push(<em key={k}>{inline(tok.slice(1, -1), k)}</em>);
    else if (tok.startsWith("!")) {
      // Never loaded from here. A remote address becomes a link; anything else is just its words.
      const [, alt, path] = /^!\[([^\]]*)\]\(<?([^)>]*)>?\)$/.exec(tok)!;
      nodes.push(/^https?:\/\//i.test(path) ? link(path, alt || path, k) : alt || path);
    } else {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      nodes.push(mm ? link(mm[2], mm[1], k) : tok);
    }
    rest = rest.slice(m.index + tok.length);
  }
  return nodes;
}
