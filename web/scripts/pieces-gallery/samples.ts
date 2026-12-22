import type { PieceEnv } from "@/components/pieces/Piece";

export type Block = { text: string; env?: Partial<PieceEnv> };
const fence = "```";
const ui = (v: unknown, env?: Partial<PieceEnv>): Block => ({ text: fence + "ui\n" + (typeof v === "string" ? v : JSON.stringify(v)) + "\n" + fence, env });
const md = (text: string, env?: Partial<PieceEnv>): Block => ({ text, env });
const LONG = "A very long name that would never fit on one line of a phone and keeps going";
const chart = (kind: string, title: string, labels: string[], series: [string, (number | null)[]][], more: object = {}) =>
  ui({ piece: "chart", kind, title, labels, series: series.map(([name, values]) => ({ name, values })), ...more });
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug"];

export const GROUPS: { id: string; blocks: Block[] }[] = [
  { id: "stats", blocks: [
    ui({ piece: "stats", title: "After the change", items: [{ label: "Start time", value: "407 ms", was: "512 ms" }, { label: "Memory", value: "238 MB", was: "310 MB" }, { label: "Bundle", value: "108 kB" }, { label: "Tests", value: "214", was: "209" }] }),
    ui({ piece: "stats", items: [{ label: "Files", value: "3" }, { label: "Lines added", value: "1,204" }, { label: "Lines removed", value: "88" }, { label: "Checks", value: "12 of 12" }, { label: "Time", value: "4 min" }, { label: LONG, value: "1,204,882 rows/s" }] }),
    ui({ piece: "stats", items: [{ label: "Open", value: "1" }] }),
  ] },
  { id: "bars", blocks: [
    chart("bar", "Start time", ["before", "now"], [["start", [512, 407]]], { unit: "ms", focus: "now" }),
    chart("bar", "Requests by day", ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], [["requests", [1200, 1850, 1600, 2400, 2100, 700, 540]]], { focus: "Thu" }),
    chart("bar", "Time by folder", ["server/src/engine", "server/src/box", "web/src/components/chat", "web/src/lib", "core/rattle", "server/test", "web/test", "docs", LONG], [["seconds", [41, 33, 27, 19, 14, 11, 8, 3, 1]]], { unit: "s" }),
    chart("bar", "Profit and loss", ["Q1", "Q2", "Q3", "Q4"], [["result", [-30, 45, 80, -12]]], { unit: "$" }),
  ] },
  { id: "bars2", blocks: [
    chart("bar", "Size by release", ["0.8", "0.9", "0.10"], [["server", [120, 140, 135]], ["screen", [300, 280, 350]]], { unit: "kB" }),
    chart("bar", "Nothing yet", ["a", "b"], [["count", [0, 0]]]),
    chart("bar", "Change", ["memory", "speed"], [["percent", [-23, 8]]], { unit: "%" }),
  ] },
  { id: "lines", blocks: [
    chart("line", "Latency over the week", ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], [["p50", [120, 118, 131, 110, 96, 92, 90]], ["p95", [410, 380, 460, 350, 300, 280, 270]]], { unit: "ms", focus: "p95" }),
    chart("area", "Downloads", months, [["downloads", [200, 340, 310, 520, 640, 610, 900, 1240]]]),
    chart("line", "Temperature with a gap", months, [["celsius", [-4, -2, 3, null, 14, 19, 22, 21]]]),
    chart("line", "One value", ["today"], [["score", [72]]]),
  ] },
  { id: "donut", blocks: [
    chart("donut", "Where the bundle goes", ["react-dom", "app code", "icons", "styles", "fonts", "clsx", "merge", "other bits"], [["kB", [58, 31, 9, 8, 6, 1, 4, 2]]], { unit: "kB", focus: "app code" }),
    chart("donut", "All zero", ["a", LONG], [["n", [0, 0]]]),
  ] },
  { id: "table", blocks: [
    ui({ piece: "table", title: "Slowest tests", columns: ["Test", "File", "Time", "Share"], rows: Array.from({ length: 34 }, (_, i) => [["opens a long run", "keeps a box closed", "undo restores files", "reads an old log"][i % 4], "server/test/" + ["run", "box", "undo", "log"][i % 4] + ".test.ts", (3.4 - i * 0.09).toFixed(1) + " s", (21 - i * 0.5).toFixed(0) + "%"]) }),
    md("| Option | What it does | Cost |\n|---|---|---|\n| **Cache** | Keeps the last answer so the same question is not asked twice in a row | 2 |\n| ~~Poll~~ | Asks every second | 11 |\n| \x60watch\x60 | Waits to be told | 1 |"),
    ui({ piece: "table", columns: ["n"], rows: [[1]] }),
  ] },
  { id: "choices", blocks: [
    ui({ piece: "choices", question: "How should old logs be kept?", options: [{ title: "Keep the last 30 days", text: "Small on disk, and enough to look back at recent work.", pick: true }, { title: "Keep everything", text: "Grows by about 40 MB a month." }, { title: "Keep nothing" }] }),
    ui({ piece: "choices", question: "Which parts should I change?", many: true, options: [{ title: "The sidebar" }, { title: "The chat", text: LONG + ". " + LONG }, { title: "Settings", pick: true }] }),
    ui({ piece: "choices", question: "Answered", options: [{ title: "Ship it" }, { title: "Wait", text: "Until Monday." }] }, { answered: "Ship it" }),
    ui({ piece: "choices", question: "Busy", many: true, options: [{ title: "One" }, { title: "Two" }] }, { send: null }),
  ] },
  { id: "form", blocks: [
    ui({ piece: "form", title: "New release", fields: [{ name: "v", label: "Version", type: "text", value: "0.11.0" }, { name: "c", label: "Channel", type: "choice", options: ["Stable", "Beta", "Nightly"], value: "Beta" }, { name: "r", label: "Region", type: "choice", options: ["North America", "South America", "Europe", "Africa", "Asia Pacific"] }, { name: "n", label: "Users to reach first", type: "number", value: "50" }, { name: "t", label: "Tag it in git", type: "yesno", value: "yes" }, { name: "a", label: "Announce it", type: "yesno" }], send: "Release" }),
    ui({ piece: "form", title: "Sent already", fields: [{ name: "v", label: "Version", type: "text" }, { name: "t", label: "Tag it", type: "yesno" }] }, { answered: "Version: 1.2\nTag it: yes" }),
  ] },
  { id: "flow", blocks: [
    ui({ piece: "flow", title: "How a change is proved", nodes: [{ id: "a", label: "Your ask" }, { id: "b", label: "Snapshot", note: "files as they were" }, { id: "c", label: "Agent works" }, { id: "d", label: "Run the check" }, { id: "e", label: "Passed", note: "a card says so" }, { id: "f", label: "Failed" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "d" }, { from: "d", to: "e", label: "exit 0" }, { from: "d", to: "f", label: "exit 1" }, { from: "f", to: "c", label: "try again" }] }),
    ui({ piece: "flow", title: "Wide, with long ways round", nodes: ["Screen", "Server", "Box", "Snapshots", "Model", "Keys", "Log", "Disk"].map((l) => ({ id: l, label: l })), edges: [["Screen", "Server"], ["Server", "Box"], ["Server", "Snapshots"], ["Server", "Model"], ["Server", "Keys"], ["Server", "Log"], ["Box", "Disk"], ["Snapshots", "Disk"], ["Screen", "Disk"], ["Log", "Disk"]].map(([from, to], i) => ({ from, to, ...(i === 8 ? { label: "never directly" } : {}) })) }),
    ui({ piece: "flow", nodes: [{ id: "x", label: LONG }, { id: "y", label: "Alone" }], edges: [] }),
  ] },
  { id: "steps", blocks: [
    ui({ piece: "steps", title: "The plan", items: [{ title: "Read the log format", state: "done" }, { title: "Write the new reader", text: "Old logs must still open.", state: "done" }, { title: "Move the screen over", text: LONG + ". " + LONG, state: "now" }, { title: "Delete the old reader", state: "later" }, { title: "Run everything", state: "later" }] }),
  ] },
  { id: "compare", blocks: [
    ui({ piece: "compare", title: "Where to keep runs", columns: [{ title: "SQLite file", good: ["Fast to search", "One file to back up"], bad: ["Needs a schema"], pick: true }, { title: "Plain log files", good: ["Readable by hand", "Nothing to migrate"], bad: ["Slow to search", "Grows without end"] }] }),
    ui({ piece: "compare", columns: [{ title: "Small", good: ["Cheap"], bad: ["Weak at long jobs"] }, { title: "Middle", good: ["Good enough for most"], bad: [] }, { title: LONG, good: ["Best answers", LONG], bad: ["Costs the most"] }] }),
  ] },
  { id: "images", blocks: [
    ui({ piece: "images", title: "Before and after", items: [{ path: "shots/wide.svg", caption: "The old screen" }, { path: "./shots/tall.svg", caption: "On a phone" }, { path: "/home/dev/app/shots/square.svg" }] }),
    md("The new layout:\n\n![Wide screen](shots/wide.svg)\n\nand ![a remote one](https://example.com/x.png) stays a link."),
    ui({ piece: "images", items: [{ path: "shots/missing.png" }] }),
  ] },
  { id: "page", blocks: [
    ui({ piece: "page", path: "demo/index.html", title: "The landing page", height: 320 }),
    ui({ piece: "page", path: "/etc/passwd" }),
    md(fence + "ui-html\n<h3 style='margin:0 0 8px'>A drawing of its own</h3><svg width='100%' height='80'><rect width='60%' height='80' rx='8' fill='#8b92a0'/></svg>\n" + fence),
  ] },
  { id: "broken", blocks: [
    md("Words before.\n\n" + fence + "ui\n{\"piece\":\"chart\", oops}\n" + fence + "\n\nWords after."),
    ui({ piece: "nope" }),
    md(fence + "ui\n{\"piece\":\"chart\",\"kind\":\"bar\",\"title\":\"Still being written\",\"labels\":[\"a\",\"b\",\"c\",\"d\"],\"series\":[{\"name\":\"n\",\"values\":[4,9"),
    md(fence + "ui\n{\"piece\":\"ta"),
    md("## A heading\n\n- a list\n- beside pieces\n\n" + fence + "ui\n{\"piece\":\"steps\",\"items\":[\"One\",\"Two\"]}\n{\"piece\":\"stats\",\"items\":[{\"label\":\"a\",\"value\":\"1\"}]}\n{\"piece\":\"gone\"}\n" + fence),
  ] },
];
