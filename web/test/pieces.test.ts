// Reading what the agent wrote, and the sums behind the drawings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readPiece } from "../src/lib/pieces.ts";
import { cellNumber, niceScale, numericColumn, valueText } from "../src/lib/chart-scale.ts";
import { crossings, layoutFlow } from "../src/lib/flow-layout.ts";
import { routeEdges, type Box } from "../src/lib/flow-route.ts";
import { projectUrl } from "../src/lib/project-url.ts";

const read = (v: unknown) => readPiece(typeof v === "string" ? v : JSON.stringify(v));
const piece = (v: unknown): any => {
  const r = read(v);
  assert.ok(r.piece, JSON.stringify(r));
  return r.piece;
};
const chart = { piece: "chart", kind: "bar", title: "Start time", unit: "ms", labels: ["before", "now"], series: [{ name: "start", values: [512, 407] }], focus: "now" };
const flow = { piece: "flow", nodes: [{ id: "a", label: "Ask" }, { id: "b", label: "Check \"it\" \u00e9" }], edges: [{ from: "a", to: "b", label: "then" }] };
const form = { piece: "form", title: "Setup", fields: [{ name: "n", label: "Name", type: "text", value: "x" }, { name: "d", label: "Dark", type: "yesno", value: true }] };

test("a block is read, unknown fields ignored, numbers and strings turned round", () => {
  const p = piece({ ...chart, extra: 1, labels: [2024, "now"], series: [{ name: 7, values: ["1,204", "x"] }] });
  assert.deepEqual(p.labels, ["2024", "now"]);
  assert.deepEqual(p.series, [{ name: "7", values: [1204, null] }]);
  assert.deepEqual(piece({ piece: "stats", items: [{ label: "a", value: 4 }, { label: "b" }, 7, null] }).items, [{ label: "a", value: "4" }]);
  assert.equal(piece(form).fields[1].value, "yes");
});

test("trailing commas and comments are forgiven; a // inside a string is not a comment", () => {
  const p = piece('// head\n{"piece":"steps", /* c */ "items":[{"title":"see http://x", "state":"done",},], } // tail');
  assert.deepEqual(p.items, [{ title: "see http://x", state: "done" }]);
});

test("several objects are several pieces, and a bad one beside them is said", () => {
  const two = read(JSON.stringify(chart) + "\n" + JSON.stringify(flow));
  assert.equal(two.more!.length, 1);
  assert.ok(!two.broken);
  assert.equal(read("[" + JSON.stringify(chart) + "," + JSON.stringify(flow) + "]").more!.length, 1);
  assert.equal(read(JSON.stringify(chart) + " {nonsense").broken, true);
  assert.equal(read(JSON.stringify(chart) + ' {"piece":"nope"}').broken, true);
});

test("cut at every character, an open block never throws or shows half a number", () => {
  for (const sample of [chart, flow, form]) {
    const text = JSON.stringify(sample, null, 2);
    let seen = 0;
    for (let i = 0; i <= text.length; i++) {
      const r: any = readPiece(text.slice(0, i), { open: true });
      assert.equal(r.drawing, true, "at " + i + ": " + JSON.stringify(r));
      if (!r.piece) continue;
      seen++;
      for (const v of r.piece.series?.[0].values ?? []) assert.ok(v === 512 || v === 407, "half a number: " + v);
      assert.doesNotThrow(() => readPiece(text.slice(0, i)));
    }
    assert.ok(seen > 10, "it grows while it is written");
    assert.deepEqual(piece(text), (readPiece(text, { open: true }) as any).piece);
  }
});

test("what cannot be read is a problem, not a crash", () => {
  for (const bad of ["", "hello", "{", '{"piece":"chart"', "42", "null", "[]", '{"piece":"nope"}', '{"piece":"toString"}', '{"piece":"__proto__"}', '{"piece":["chart"]}', '{"piece":"stats","items":"x"}', '{"a":tru}', "{a:1}", "[".repeat(100_000), "{".repeat(100_000), "x".repeat(300_000)])
    assert.ok(read(bad).problem, bad.slice(0, 40));
});

test("limits and hostile input", () => {
  const rows = Array.from({ length: 10_000 }, (_, i) => [i, "a"]);
  const table = piece({ piece: "table", columns: ["n", "s"], rows });
  assert.equal(table.rows.length, 500);
  assert.equal(table.left, 9500);
  assert.ok(piece({ piece: "stats", items: [{ label: "x".repeat(100_000), value: "1" }] }).items[0].label.length <= 60);
  assert.equal(piece({ piece: "stats", items: Array(50).fill({ label: "a", value: "1" }) }).items.length, 6);
  const many = piece({ piece: "flow", nodes: Array.from({ length: 40 }, (_, i) => ({ id: "n" + i, label: "N" })), edges: [{ from: "n0", to: "gone" }, { from: "n0", to: "n0" }, { from: "n0", to: "n1" }] });
  assert.equal(many.nodes.length, 14);
  assert.equal(many.edges.length, 1);
  const sly = piece('{"__proto__":{"polluted":1},"piece":"table","columns":["__proto__","constructor"],"rows":[[[[1]],{"a":1}],["b",true],"no"]}');
  assert.equal(({} as any).polluted, undefined);
  assert.deepEqual(sly.rows, [["", ""], ["b", "yes"]]);
  assert.ok(read({ piece: "chart", labels: ["a"], series: [{ values: [[1]] }] }).problem);
});

test("a long list of pictures keeps every one, and any over the limit are counted", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ path: "shots/card-" + (i + 1) + ".png", caption: "Card " + (i + 1) }));
  const all = piece({ piece: "images", items: many(17) });
  assert.equal(all.items.length, 17);
  assert.equal(all.left, undefined);
  const capped = piece({ piece: "images", items: [...many(200), ...Array.from({ length: 50 }, () => ({ path: "shots/rest.png" }))] });
  assert.equal(capped.items.length, 200);
  assert.equal(capped.left, 50);
  const bad = piece({ piece: "images", items: [...many(200), { caption: "no path" }, null] });
  assert.equal(bad.left, undefined);
});

test("layouts: every box gets one place, loops end, parts that do not connect stand side by side", () => {
  const e = (from: string, to: string) => ({ from, to });
  const loop = layoutFlow(["a", "b", "c"], [e("a", "b"), e("b", "c"), e("c", "a")]);
  assert.deepEqual(loop.layers, [["a"], ["b"], ["c"]]);
  assert.deepEqual(loop.back, [false, false, true]);
  const apart = layoutFlow(["a", "b", "c", "d", "e"], [e("a", "b"), e("c", "d")]);
  assert.deepEqual(apart.layers.flat().sort(), ["a", "b", "c", "d", "e"]);
  assert.equal(apart.layers.length, 2);
  // Longest path: the short cut does not pull the end up.
  assert.deepEqual(layoutFlow(["a", "b", "c"], [e("a", "c"), e("a", "b"), e("b", "c")]).layers, [["a"], ["b"], ["c"]]);
  const cross = [e("a", "d"), e("b", "c")];
  assert.equal(crossings(layoutFlow(["a", "b", "c", "d"], cross).layers, cross), 0);
});

test("lines go round boxes, never through them", () => {
  const boxes = new Map<string, Box>([
    ["a", { x: 100, y: 0, w: 100, h: 40 }],
    ["b", { x: 100, y: 80, w: 100, h: 40 }],
    ["c", { x: 100, y: 160, w: 100, h: 40 }],
  ]);
  const edges = [{ from: "a", to: "c", label: "skip" }, { from: "c", to: "a" }];
  const drawn = routeEdges(boxes, edges, [false, true], 300, 40);
  assert.equal(drawn.length, 2);
  assert.equal(drawn[1].back, true);
  for (const d of drawn) {
    const pts = [...d.d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    for (let i = 1; i < pts.length; i++)
      for (let t = 0; t <= 1; t += 0.05) {
        const [x, y] = [0, 1].map((k) => pts[i - 1][k] + (pts[i][k] - pts[i - 1][k]) * t);
        const mid = boxes.get("b")!;
        assert.ok(!(x > mid.x && x < mid.x + mid.w && y > mid.y && y < mid.y + mid.h), "through b at " + x + "," + y);
      }
  }
  const at = drawn[0].label!;
  assert.ok([...boxes.values()].every((b) => at.x + at.w <= b.x || at.x >= b.x + b.w || at.y + 18 <= b.y || at.y >= b.y + b.h));
});

test("a label sits on its own line, not on one it could be mistaken for", () => {
  const boxes = new Map<string, Box>([
    ["a", { x: 0, y: 0, w: 100, h: 40 }],
    ["b", { x: 140, y: 0, w: 100, h: 40 }],
    ["c", { x: 70, y: 100, w: 100, h: 40 }],
  ]);
  const drawn = routeEdges(boxes, [{ from: "a", to: "c" }, { from: "b", to: "c", label: "from b" }], [false, false], 240, 60);
  const l = drawn[1].label!;
  assert.ok(l.x + l.w / 2 > 120, "the label is on b's side: " + l.x);
});

test("scales have three or four round steps", () => {
  assert.deepEqual(niceScale([512, 407]).ticks, [0, 200, 400, 600]);
  assert.deepEqual(niceScale([0, 0]).ticks, [0, 1, 2, 3]);
  assert.deepEqual(niceScale([]).ticks, [0, 1, 2, 3]);
  for (const values of [[-30, 80], [-5], [5], [7, 7, 7], [-2, -900], [0.001, 0.0032], [1e12, 3e12], [99, 101]])
    for (const zero of [true, false]) {
      const s = niceScale(values, zero);
      assert.ok(s.ticks.length >= 2 && s.ticks.length <= 5, values + " " + s.ticks);
      assert.ok(s.min <= Math.min(...values) && s.max >= Math.max(...values), values + " " + s.ticks);
      if (zero) assert.ok(s.ticks.includes(0), values + " " + s.ticks);
    }
  assert.ok(niceScale([99, 101], false).min > 0);
  assert.equal(valueText(42, "%"), "42%");
  assert.equal(valueText(-4, "$"), "-$4");
  assert.equal(valueText(1204, "MB"), "1,204 MB");
});

test("numbers are told from words", () => {
  for (const [text, n] of [["3.1 s", 3.1], ["900 ms", 0.9], ["42%", 42], ["1,204", 1204], ["-7", -7], ["$12", 12]] as const) assert.equal(cellNumber(text), n, text);
  for (const text of ["", "v1.2.3", "3 files changed", "2024-01-02", "about 4", "12,34"]) assert.equal(cellNumber(text), null, text);
  assert.equal(numericColumn([["1"], ["-"], [""]], 0), true);
  assert.equal(numericColumn([["1"], ["two"]], 0), false);
});

test("only project files get an address", () => {
  const url = (p: string) => projectUrl(p, "/preview/s1/", "/home/u/app");
  assert.equal(url("./a b.png"), "/preview/s1/a%20b.png");
  assert.equal(url("/home/u/app/x/y.html"), "/preview/s1/x/y.html");
  for (const bad of ["/etc/passwd", "/home/u/app2/x", "../x", "a/../../x", "https://e.test/a", "//e.test/a", "data:text/html,x", "javascript:alert(1)", ""]) assert.equal(url(bad), null, bad);
});
