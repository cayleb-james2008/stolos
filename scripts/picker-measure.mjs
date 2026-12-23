// Measure the picker on a private set of real messages. Nothing from the messages or labels goes in the repo.
// Usage: node scripts/picker-measure.mjs --messages FILE --labels FILE --vault DIR [--servers FILE] [--out FILE]
// messages: [{ s: sessionId, d: projectFolder, title?, text }]
// labels: [{ i: messageIndex, expect: null | [candidateId, ...], why? }]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { clearSourceCache, loadSources, pickForMessage } from "../server/src/picker-sources.ts";
import { clearIndexCache } from "../server/src/picker.ts";
import { skillAccess } from "../server/src/run/skills.ts";

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
const need = ["messages", "labels", "vault"];
for (const name of need) {
  if (!args[name]) throw new Error("missing --" + name);
}
const vault = path.resolve(args.vault);
const messages = JSON.parse(fs.readFileSync(args.messages, "utf8"));
const labels = JSON.parse(fs.readFileSync(args.labels, "utf8"));
const toolFile = args.servers && fs.existsSync(args.servers) ? JSON.parse(fs.readFileSync(args.servers, "utf8")) : {};
const servers = Object.entries(toolFile).map(([name, v]) => ({ name, offer: v.offer }));

// Past runs from the same records: each conversation is one run in its folder.
const bySession = new Map();
for (const m of messages) {
  if (!bySession.has(m.s)) bySession.set(m.s, { id: m.s, projectId: m.d, fxSessionId: null, title: m.title || "Untitled run", createdAt: 0, updatedAt: 1, status: "idle", turns: 1, messages: [] });
  bySession.get(m.s).messages.push(m.text);
}
const sessions = [...bySession.values()];
sessions.forEach((s, i) => (s.updatedAt = i + 1));
const store = {
  listSessions: (projectId) => sessions.filter((s) => !projectId || s.projectId === projectId),
  readCompactedEvents: (id) => {
    const s = sessions.find((x) => x.id === id);
    return (s?.messages ?? []).map((text, i) => ({ seq: i + 1, at: i + 1, type: "user.message", data: { text } }));
  },
  readEvents: (id) => store.readCompactedEvents(id),
};

// Before the picker, the app sent the folder note, all lessons, recent 3 runs, Fleet's router note, all tools and roles.
const catalogFile = path.join(vault, "skills.json");
const catalog = fs.existsSync(catalogFile) ? JSON.parse(fs.readFileSync(catalogFile, "utf8")) : null;
const fleetRouter = process.env.FLEET_ROUTER || "";
const lessonLines = fs.existsSync(path.join(vault, "lessons.md")) ? fs.readFileSync(path.join(vault, "lessons.md"), "utf8").split(/\r?\n/) : [];
const lessonIds = [];
for (const line of lessonLines) {
  const m = /^\s*-\s+(?:\[\d+x,\s*\d{4}-\d\d-\d\d\]\s*)?(.+?)\s*$/.exec(line);
  if (m && m[1].trim().length >= 12) lessonIds.push("lesson:vault:" + lessonIds.length + 1);
}
function folderNoteIds(folder) {
  const dir = path.join(vault, "projects");
  const out = [];
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  } catch {
    return out;
  }
  for (const file of files) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    const head = text.startsWith("---") ? text.slice(3, text.indexOf("\n---", 3)) : "";
    const paths = [...head.matchAll(/^\s+-\s+(.+)$/gm)].map((m) => m[1].trim().replace(/^~(?=\/)/, process.env.HOME || ""));
    if (paths.some((p) => folder === p || folder.startsWith(p + "/"))) out.push("note:" + file.slice(0, -3));
  }
  return out;
}
function fleetSkillIds(message, folder) {
  if (!fleetRouter || !fs.existsSync(fleetRouter) || !catalog) return [];
  try {
    const out = execFileSync("python3", [fleetRouter, "--route", message.slice(0, 8000)], { cwd: folder, timeout: 3000, encoding: "utf8", env: { ...process.env, HARNESS_SKILL_REFRESH: "0" } });
    const names = new Set(skillAccess(folder).names.keys());
    const ids = [];
    for (const line of out.split("\n")) {
      if (!line.startsWith("- ")) continue;
      for (const part of line.slice(line.indexOf(": ") + 2).split(", ")) {
        const mm = /\/skills\/([^/]+)\/SKILL\.md/.exec(part.trim());
        if (mm && names.has(mm[1])) ids.push("skill:" + mm[1]);
      }
    }
    return [...new Set(ids)];
  } catch {
    return [];
  }
}
function currentOffers(message, folder, sessionId) {
  return [
    ...folderNoteIds(folder),
    ...lessonIds,
    ...sessions.filter((s) => s.projectId === folder && s.id !== sessionId).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3).map((s) => "run:" + s.id),
    ...fleetSkillIds(message, folder),
    ...servers.map((s) => "tool:" + s.name),
    ...["scout", "builder", "reviewer"].map((r) => "role:" + r),
  ];
}

const result = { total: labels.length, needNothing: 0, needSomething: 0, after: { hit3: 0, abstain: 0, falseOffer: 0, ms: [], coldMs: [] }, before: { hit3: 0, any: 0, abstain: 0 }, misses: [], falseOffers: [] };
for (const entry of labels) {
  const msg = messages[entry.i];
  if (!msg) throw new Error("missing message " + entry.i);
  const text = msg.text;
  const folder = msg.d;
  const expect = entry.expect;
  const opts = { project: folder, vault, store, projectId: folder, excludeSessionId: msg.s, servers };
  // Warm: steady state, sources and index already built for this project.
  clearSourceCache();
  clearIndexCache();
  loadSources({ ...opts, fresh: true });
  pickForMessage(text, { ...opts, fresh: false });
  const offered = pickForMessage(text, { ...opts, fresh: false });
  result.after.ms.push(offered.ms);
  // Cold: first message for a project, no sources or index yet.
  clearSourceCache();
  clearIndexCache();
  result.after.coldMs.push(pickForMessage(text, { ...opts, fresh: true }).ms);
  const before = currentOffers(text, folder, msg.s);
  if (!expect || expect.length === 0) {
    result.needNothing++;
    if (offered.items.length === 0) result.after.abstain++;
    else {
      result.after.falseOffer++;
      result.falseOffers.push({ i: entry.i, got: offered.items.map((x) => [x.id, +x.score.toFixed(2)]), text: text.slice(0, 120).replace(/\n/g, " ") });
    }
    if (before.length === 0) result.before.abstain++;
  } else {
    result.needSomething++;
    const ids = offered.items.map((i) => i.id);
    if (ids.slice(0, 3).some((id) => expect.includes(id))) result.after.hit3++;
    else result.misses.push({ i: entry.i, expect, got: offered.items.map((x) => [x.id, +x.score.toFixed(2), +x.lexical.toFixed(2), +x.semantic.toFixed(2), x.hint]), text: text.slice(0, 140) });
    if (before.some((id) => expect.includes(id))) result.before.any++;
    if (before.slice(0, 3).some((id) => expect.includes(id))) result.before.hit3++;
  }
}
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + "%" : "n/a");
const pctile = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))];
};
const stat = (arr) => ({ mean: +(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1), p50: +pctile(arr, 0.5).toFixed(1), p95: +pctile(arr, 0.95).toFixed(1), max: +Math.max(...arr).toFixed(1) });
const summary = {
  total: result.total,
  needSomething: result.needSomething,
  needNothing: result.needNothing,
  after_hit_at_3: pct(result.after.hit3, result.needSomething),
  after_abstain_when_nothing: pct(result.after.abstain, result.needNothing),
  after_false_offer: pct(result.after.falseOffer, result.needNothing),
  before_hit_at_3: pct(result.before.hit3, result.needSomething),
  before_any_offer_hit: pct(result.before.any, result.needSomething),
  before_abstain_when_nothing: pct(result.before.abstain, result.needNothing),
  after_ms_warm: stat(result.after.ms),
  after_ms_cold: stat(result.after.coldMs),
};
console.log(JSON.stringify(summary, null, 2));
if (args.out) fs.writeFileSync(args.out, JSON.stringify({ summary, misses: result.misses, falseOffers: result.falseOffers }, null, 2));
console.log("misses", result.misses.length);
for (const m of result.misses) console.log("-", m.i, "want", m.expect.join("/"), "got", JSON.stringify(m.got), "::", m.text);
console.log("false offers", result.falseOffers.length);
for (const m of result.falseOffers) console.log("+", m.i, JSON.stringify(m.got), "::", m.text);
