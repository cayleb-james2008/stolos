// Marks inside a line. A picture here is a link: project pictures on their own line are drawn by markdown.tsx.
import React, { useContext } from "react";
import { PieceContext } from "@/components/pieces/context";

// An address in running text: brackets only in pairs, and the marks of the sentence around it are not part of it.
const PAIR = /\([^\s<>"'`|()]*\)/.source;
const ADDRESS = `\\bhttps?:\\/\\/(?:[^\\s<>"'\`|()…—–“”‘’«»]|${PAIR})*(?:[^\\s<>"'\`|().,:;!?\\]}*…—–“”‘’«»]|${PAIR})`;
// Code may be fenced by more than one backtick, so that it can hold backticks itself.
const MARKS = /(?<!`)(`+)(?!`)[^]*?[^`]\1(?!`)|(\*\*(?:[^*]|\*(?!\*)[^*]+\*)+\*\*)|((?<!\w)__(?:[^_]|(?<=[^\W_])_(?=[^\W_]))+__(?!\w))|(\*[^*\s][^*\n]*\*)|((?<!\w)_(?:[^_\n]|(?<=[^\W_])_(?=[^\W_]))+_(?!\w))|(!\[[^\]]*\]\((?:<[^>\n]+>|[^)\s]+)\))|(\[[^\]]+\]\((?:https?:\/\/(?:[^()\s]|\([^()\s]*\))+|#[^)\s]*)\))|(~~[^~]+~~)/;
const INLINE = new RegExp(`${MARKS.source}|(${ADDRESS})`);
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?=[:/?#]|$)/i;

function Link({ href, text }: { href: string; text: React.ReactNode }) {
  const { openLocal } = useContext(PieceContext);
  // A server in the box answers only once its port is opened, so the browser's own ways to follow are taken over.
  const local = openLocal && LOCAL.test(href);
  const open = (e: React.MouseEvent, apart: boolean) => {
    e.preventDefault();
    openLocal!(href, apart);
  };
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" onClick={local ? (e) => open(e, e.ctrlKey || e.metaKey || e.shiftKey) : undefined} onAuxClick={local ? (e) => e.button === 1 && open(e, true) : undefined}>
      {text}
    </a>
  );
}
const link = (href: string, text: string, key: string) => <Link key={key} href={href} text={text} />;

/** What stands between the backticks, without the one space on each side that keeps an inner backtick apart. */
function codeIn(token: string): string {
  const ticks = /^`+/.exec(token)![0].length;
  const code = token.slice(ticks, -ticks);
  return /^ [^]*\S[^]* $/.test(code) ? code.slice(1, -1) : code;
}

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
    if (tok.startsWith("`")) {
      const code = codeIn(tok);
      nodes.push(/^https?:\/\/\S+$/i.test(code) ? <Link key={k} href={code} text={<code>{code}</code>} /> : <code key={k}>{code}</code>);
    } else if (tok.startsWith("**") || tok.startsWith("__")) nodes.push(<strong key={k}>{inline(tok.slice(2, -2), k)}</strong>);
    else if (tok.startsWith("~~")) nodes.push(<s key={k}>{inline(tok.slice(2, -2), k)}</s>);
    else if (tok.startsWith("*") || tok.startsWith("_")) nodes.push(<em key={k}>{inline(tok.slice(1, -1), k)}</em>);
    else if (/^https?:/i.test(tok)) nodes.push(link(tok, tok, k));
    else if (tok.startsWith("!")) {
      // Never loaded from here. A remote address becomes a link; anything else is just its words.
      const [, alt, path] = /^!\[([^\]]*)\]\(<?([^)>]*)>?\)$/.exec(tok)!;
      nodes.push(/^https?:\/\//i.test(path) ? link(path, alt || path, k) : alt || path);
    } else {
      const mm = /^\[([^\]]+)\]\((.+)\)$/.exec(tok);
      nodes.push(mm ? link(mm[2], mm[1], k) : tok);
    }
    rest = rest.slice(m.index + tok.length);
  }
  return nodes;
}
