import React from "react";
import { Copy } from "../components/ui/Copy.tsx";
import { Piece } from "@/components/pieces/Piece";
import { Table } from "@/components/pieces/Table";
import { isRemote } from "./project-url.ts";
import { inline } from "./md-inline.tsx";

function paragraphs(lines: string[], keyBase: string): React.ReactNode {
  return lines.map((l, i) => (
    <React.Fragment key={keyBase + "-l" + i}>
      {i > 0 && <br />}
      {inline(l, keyBase + "-" + i)}
    </React.Fragment>
  ));
}

const PICTURE = /!\[([^\]]*)\]\((<[^>\n]+>|[^)\s]+)\)/g;

/** A paragraph's project pictures are drawn after its words; everything else stays where it was. */
function paragraph(lines: string[], key: string): React.ReactNode {
  const shots: { path: string; caption?: string }[] = [];
  const said = lines.map((line) =>
    line.replace(PICTURE, (all, alt: string, target: string) => {
      const path = target.replace(/^<|>$/g, "");
      if (isRemote(path) || shots.length >= 6) return all;
      shots.push({ path, ...(alt ? { caption: alt } : {}) });
      return "";
    }),
  ).filter((l) => l.trim());
  if (!shots.length) return <p key={key}>{paragraphs(lines, key)}</p>;
  return (
    <React.Fragment key={key}>
      {said.length > 0 && <p>{paragraphs(said, key)}</p>}
      <Piece kind="ui" source={JSON.stringify({ piece: "images", items: shots })} />
    </React.Fragment>
  );
}

/** Small, safe markdown -> React renderer (no HTML injection). Covers what coding agents actually emit.
 *  `plain`: his own text. What would be a drawn piece in an answer stands there as he wrote it. */
export function Markdown({ text, plain }: { text: string; plain?: boolean }) {
  const src = String(text || "").replace(/\r\n?/g, "\n");
  const lines = src.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;
  const k = () => "b" + key++;

  while (i < lines.length) {
    const line = lines[i];

    // code fence
    const fence = /^(`{3,})(.*)$/.exec(line.trim());
    if (fence) {
      const lang = fence[2].trim();
      const closing = new RegExp("^`{" + fence[1].length + ",}\\s*$");
      const buf: string[] = [];
      i++;
      while (i < lines.length && !closing.test(lines[i].trim())) {
        buf.push(lines[i]);
        i++;
      }
      // Without its end it is still being written.
      const open = i >= lines.length;
      i++; // closing fence
      blocks.push(
        !plain && (lang === "ui" || lang === "ui-html") ? (
          <Piece key={k()} kind={lang} source={buf.join("\n")} open={open} />
        ) : (
          <div key={k()} className="code-block">
            <pre data-lang={lang || undefined}>
              <code>{buf.join("\n")}</code>
            </pre>
            <Copy text={() => buf.join("\n")} label="Copy this code" />
          </div>
        ),
      );
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    // A piece whose fence was forgotten: everything up to the next empty line.
    if (!plain && /^\s*\{\s*"piece"\s*:/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^\s*`{3,}/.test(lines[i])) buf.push(lines[i++]);
      blocks.push(<Piece key={k()} kind="ui" source={buf.join("\n")} open={i >= lines.length} />);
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
      blocks.push(<Table key={k()} columns={head} rows={rows} render={inline} />);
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
    blocks.push(paragraph(buf, k()));
  }

  return <div className="md">{blocks.length ? blocks : <p>&nbsp;</p>}</div>;
}
