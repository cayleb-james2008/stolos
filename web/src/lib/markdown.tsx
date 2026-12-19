import React from "react";

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\n]+\*)|(_[^_\n]+_)|(\[[^\]]+\]\((?:https?:\/\/[^)\s]+|#[^)\s]*)\))|(~~[^~]+~~)/;

function inline(text: string, key: string): React.ReactNode[] {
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
    else {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      if (mm) {
        nodes.push(
          <a key={k} href={mm[2]} target="_blank" rel="noreferrer noopener">
            {mm[1]}
          </a>,
        );
      } else nodes.push(tok);
    }
    rest = rest.slice(m.index + tok.length);
  }
  return nodes;
}

function paragraphs(lines: string[], keyBase: string): React.ReactNode {
  return lines.map((l, i) => (
    <React.Fragment key={keyBase + "-l" + i}>
      {i > 0 && <br />}
      {inline(l, keyBase + "-" + i)}
    </React.Fragment>
  ));
}

/** Small, safe markdown -> React renderer (no HTML injection). Covers what coding agents actually emit. */
export function Markdown({ text }: { text: string }) {
  const src = String(text || "").replace(/\r\n?/g, "\n");
  const lines = src.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;
  const k = () => "b" + key++;

  while (i < lines.length) {
    const line = lines[i];

    // code fence
    if (/^```/.test(line.trim())) {
      const lang = line.trim().replace(/^```/, "").trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        buf.push(lines[i]);
        i++;
      }
      i++; // closing fence
      blocks.push(
        <pre key={k()} data-lang={lang || undefined}>
          <code>{buf.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min(3, h[1].length);
      const content = inline(h[2], "h" + key);
      blocks.push(
        level === 1 ? (
          <h1 key={k()}>{content}</h1>
        ) : level === 2 ? (
          <h2 key={k()}>{content}</h2>
        ) : (
          <h3 key={k()}>{content}</h3>
        ),
      );
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
      blocks.push(<hr key={k()} />);
      i++;
      continue;
    }

    if (/^\s*>/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*> ?/, ""));
        i++;
      }
      blocks.push(<blockquote key={k()}>{paragraphs(buf, "q" + key)}</blockquote>);
      continue;
    }

    // table
    if (line.includes("|") && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const splitRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push(
        <table key={k()}>
          <thead>
            <tr>
              {head.map((c, x) => (
                <th key={x}>{inline(c, "th" + x)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, y) => (
              <tr key={y}>
                {r.map((c, x) => (
                  <td key={x}>{inline(c, "td" + y + x)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }

    // lists
    if (/^\s*([-*+])\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+])\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*[-*+]\s+/, "");
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+])\s+/.test(lines[i])) {
          item += " " + lines[i].trim();
          i++;
        }
        items.push(item);
      }
      blocks.push(
        <ul key={k()}>
          {items.map((it, x) => (
            <li key={x}>{inline(it, "li" + x)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*\d+[.)]\s+/, "");
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])) {
          item += " " + lines[i].trim();
          i++;
        }
        items.push(item);
      }
      blocks.push(
        <ol key={k()}>
          {items.map((it, x) => (
            <li key={x}>{inline(it, "oli" + x)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // paragraph
    const buf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i].trim()) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*>/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    blocks.push(<p key={k()}>{paragraphs(buf, "p" + key)}</p>);
  }

  return <div className="md">{blocks.length ? blocks : <p>&nbsp;</p>}</div>;
}
