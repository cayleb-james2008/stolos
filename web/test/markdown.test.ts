// What the agent writes is shown as text with simple formatting, never as live HTML.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ root: path.join(import.meta.dirname, ".."), configFile: false, resolve: { alias: { "@": path.join(import.meta.dirname, "..", "src") } }, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const { Markdown } = await vite.ssrLoadModule("/src/lib/markdown.tsx");
const { withoutMarks } = await vite.ssrLoadModule("/src/lib/format.ts");
const render = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));

test("HTML and script links in an answer stay text", () => {
  const html = render('<img src=x onerror="alert(1)"> <script>alert(2)</script>\n\n[j](javascript:alert(3)) [d](data:text/html,x)');
  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
  assert.ok(html.includes("&lt;script&gt;alert(2)&lt;/script&gt;"));
  assert.doesNotMatch(html, /<img|<script|<a /);
});

test("the formatting agents really use", () => {
  assert.match(render("~~a __b__ c~~"), /<s>a <strong>b<\/strong> c<\/s>/);
  assert.match(render("**a *b* c** and ***d***"), /<strong>a <em>b<\/em> c<\/strong> and <strong><em>d<\/em><\/strong>/);
  assert.match(render("2 ** 3 * 4 ** 5 and 2 * 3 * 4"), /2 \*\* 3 \* 4 \*\* 5 and 2 \* 3 \* 4/);
  const inline = render("**bold** *em* ~~gone~~ `code` [site](https://example.com/a?b=1)");
  for (const part of ["<strong>bold</strong>", "<em>em</em>", "<s>gone</s>", "<code>code</code>", 'href="https://example.com/a?b=1" target="_blank" rel="noreferrer noopener"']) assert.ok(inline.includes(part), part);
  const blocks = render("# Title\r\n\r\nline one\r\nline two\r\n\r\n- item one\r\n  continued\r\n- item two\r\n\r\n1. first\r\n\r\n```ts\r\nconst x = 1 < 2;\r\n```\r\n\r\n| Name | Value |\r\n| --- | :---: |\r\n| alpha | `b` |");
  for (const part of ["<h1>Title</h1>", "line one<br/>line two", "<ul><li>item one continued</li><li>item two</li></ul>", "<ol><li>first</li></ol>", '<pre data-lang="ts"><code>const x = 1 &lt; 2;</code></pre>', "<td>alpha</td><td><code>b</code></td>"]) assert.ok(blocks.replace(/<td[^>]*>/g, "<td>").includes(part), part);
});

test("code between two backticks may hold backticks", () => {
  const html = render("| case | verdict |\n|---|---|\n| ``x=`date -u` `` | blocked |\n| `` `b` `` | fine |\n\nrun ``echo `date`-x`` or `plain`, not ``open");
  for (const part of ["<code>x=`date -u` </code>", "<code>`b`</code>", "<code>echo `date`-x</code> or <code>plain</code>, not ``open"]) assert.ok(html.includes(part), part + " in " + html);
});

test("an address is a link without any marks around it", () => {
  const html = render("Up at http://localhost:5199/a_b?c=1. See (https://example.com/x), `http://localhost:3000` and `curl http://localhost:3000`.");
  for (const href of ["http://localhost:5199/a_b?c=1", "https://example.com/x", "http://localhost:3000"]) assert.ok(html.includes('href="' + href + '"'), href + " in " + html);
  assert.ok(html.includes("><code>http://localhost:3000</code></a>"));
  assert.equal(html.match(/<a /g)!.length, 3);
});

test("an address ends where the sentence goes on", () => {
  for (const [text, href] of [
    ["Up at http://localhost:3000… wait", "http://localhost:3000"],
    ["http://localhost:3000—done", "http://localhost:3000"],
    ["“http://localhost:3000”", "http://localhost:3000"],
    ["(see http://localhost:3000/a).", "http://localhost:3000/a"],
    ["http://localhost:3000/a_(b)", "http://localhost:3000/a_(b)"],
    ["[app](http://localhost:3000/a_(b)) is up", "http://localhost:3000/a_(b)"],
    ["([app](http://localhost:3000/a))", "http://localhost:3000/a"],
    ["http://localhost:3000/?a=_b_", "http://localhost:3000/?a=_b_"],
    ["_http://localhost:3000_", "http://localhost:3000"],
    ["**http://localhost:3000**", "http://localhost:3000"],
    ["https://de.wikipedia.org/wiki/Öl", "https://de.wikipedia.org/wiki/Öl"],
  ]) {
    const html = render(text);
    assert.deepEqual([...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]), [href], text + " in " + html);
  }
});

test("a name with underscores keeps them", () => {
  const html = render("set MAX_RETRY_COUNT in my_long_name.py, _really_ and __now__, __snake_case__ too");
  assert.ok(html.includes("MAX_RETRY_COUNT in my_long_name.py, <em>really</em> and <strong>now</strong>, <strong>snake_case</strong> too"), html);
});

test("a preview has the words without the marks", () => {
  assert.equal(withoutMarks("Apply the **UI bar** ([playbook/ui](file:///x/INDEX.md)) in `Snipe`"), "Apply the UI bar (playbook/ui) in Snipe");
  assert.equal(withoutMarks("Done.\n\n**Exported API** (`src/a_b_c.js`):\n- `one(x)` first\n## Next\n* two"), "Done.\nExported API (src/a_b_c.js):\none(x) first\nNext\ntwo");
});

const fence = "```";

test("a piece whose fence was forgotten is drawn all the same, and other JSON stays text", () => {
  const html = render('Done.\n\n{"piece":"stats","items":[{"label":"Tests","value":"26"}]}\n\nMore words.');
  assert.match(html, /<p>Done\.<\/p>.*<dt[^>]*>Tests<\/dt>.*<p>More words\.<\/p>/s);
  assert.match(render('{"name":"shop"}'), /<p>\{&quot;name&quot;/);
});

test("a ui block is drawn, a broken one says so, and an unfinished one does not fail", () => {
  assert.match(render(fence + 'ui\n{"piece":"stats","items":[{"label":"Start","value":"407 ms","was":"512 ms"}]}\n' + fence), /<figure.*407 ms.*was (<!-- -->)?512 ms/s);
  assert.match(render(fence + "ui\nnot json\n" + fence), /This part could not be drawn/);
  assert.match(render(fence + 'ui\n{"piece":"st'), /Drawing/);
  assert.match(render(fence + 'ui\n{"piece":"steps","items":["One","Tw'), /One/);
});

test("a markdown table is the table piece and keeps its marks", () => {
  const html = render("| Name | Time |\n|---|---|\n| **a** | 3.1 s |");
  assert.match(html, /<figure.*aria-sort="none".*<strong>a<\/strong>/s);
});

test("a remote picture is never loaded, a project picture is the images piece", () => {
  const remote = render("see ![a cat](https://example.com/cat.png) here");
  assert.ok(!remote.includes("<img"));
  assert.match(remote, /<a href="https:\/\/example.com\/cat.png"[^>]*>a cat<\/a>/);
  assert.match(render("![Home screen](shots/home.png)"), /<figure.*shots\/home.png/s);
  for (const bad of ["![x](data:image/png;base64,AA)", "![x](//evil.test/a.png)", "![x](javascript:alert(1))"]) assert.doesNotMatch(render(bad), /<img|href=/);
});
