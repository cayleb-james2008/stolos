// What went wrong in real runs, from the app's own log. Reads only, and nothing leaves this computer.
// usage: npm run work [-- --days 7]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const at = process.argv.indexOf("--days");
const days = at > 0 ? Number(process.argv[at + 1]) : 3;
if (!(days > 0)) throw new Error("--days needs a number");
const data = process.env.FLEET_IDE_DATA || path.join(os.homedir(), ".local/share/fleet-ide");
const since = Date.now() - days * 86_400_000;
const FINE = ["VERIFIED", "ANSWERED", "CHECKED"];
/** Nothing went wrong when only a text was changed. */
const NOTHING_TO_TEST = "Not checked: only documents changed.";
const CORRECTION = /\b(no|nope|wrong|still|again|instead|actually|did ?n.?t|does ?n.?t|is ?n.?t|not what|why|undo|fix)\b/i;
const short = (text, n) => (text = String(text ?? "").replace(/\s+/g, " ").trim()).length > n ? text.slice(0, n) + "…" : text;
const time = (ms) => (ms < 90_000 ? Math.round(ms / 1000) + " s" : Math.round(ms / 60_000) + " min");

function* events(file) {
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    try {
      yield JSON.parse(line);
    } catch {} // a line cut off by a crash
  }
}

/** The turns of one run, each with what he waited for, how it ended and what he said next. */
function turns(file) {
  const all = [];
  const asks = new Map();
  let turn = null;
  for (const { type, at: when, data: d = {} } of events(file)) {
    if (type === "user.message") {
      if (turn && turn.ended) turn.next = d.text;
      turn = { at: when, words: d.text, asks: [], ended: false };
      all.push(turn);
    } else if (!turn) continue;
    else if (type === "ask") asks.set(d.id, { turn, when, title: d.title });
    // Closed without his answer: it no longer mattered.
    else if (type === "ask.done" && asks.has(d.id) && d.choice !== null) {
      const ask = asks.get(d.id);
      ask.turn.asks.push({ title: ask.title, waited: when - ask.when, choice: d.choice });
    } else if (type === "result") {
      const same = all.findLast((t) => t.result?.turnId === d.turnId) ?? turn;
      same.undone ||= Boolean(d.undo?.done);
      same.result = d;
    } else if (type === "turn.ended") Object.assign(turn, { ended: true, stop: d.stopReason, error: d.error });
  }
  return all;
}

function trouble(t) {
  const out = [];
  const r = t.result;
  if (t.error) out.push("broke: " + short(t.error, 200));
  else if (t.stop === "cancelled") out.push("stopped by hand after " + time((r?.seconds ?? 0) * 1000));
  else if (r && !FINE.includes(r.word) && r.reason !== NOTHING_TO_TEST) out.push(r.word + ": " + short(r.reason || r.line, 200));
  if (t.undone) out.push("undone afterwards");
  if (t.asks.length) out.push(`asked ${t.asks.length} time${t.asks.length > 1 ? "s" : ""}, waited ${time(t.asks.reduce((s, a) => s + a.waited, 0))}: ` + t.asks.map((a) => short(a.title, 60)).join(" / "));
  if (r?.seconds > 600) out.push("took " + time(r.seconds * 1000));
  if (t.next && CORRECTION.test(t.next.slice(0, 120))) out.push("next message: " + JSON.stringify(short(t.next, 200)));
  return out;
}

const folder = path.join(data, "sessions");
const found = [];
let seen = 0;
for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
  const file = path.join(folder, name);
  if (!name.endsWith(".jsonl") || fs.statSync(file).mtimeMs < since) continue;
  for (const t of turns(file)) {
    if (t.at < since) continue;
    seen++;
    const what = trouble(t);
    if (what.length) found.push({ ...t, what, run: name.slice(0, -6) });
  }
}
found.sort((a, b) => a.at - b.at);
for (const t of found) {
  console.log(`\n${new Date(t.at).toLocaleString("sv").slice(0, 16)}  ${t.run}  ${JSON.stringify(short(t.words, 140))}`);
  for (const line of t.what) console.log("  - " + line);
}
console.log(`\n${found.length} of ${seen} turns in the last ${days} days had trouble.`);
