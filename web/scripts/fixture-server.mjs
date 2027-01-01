// Serves the built app with made-up runs from ../fixtures. A development tool; the app knows nothing of it.
//   node scripts/fixture-server.mjs big-job
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { BASE, standIn, standInShell } from "./stand-ins.mjs";

const WEB = path.join(import.meta.dirname, "..");
const DIST = path.join(WEB, "dist");
const read = (name) => JSON.parse(fs.readFileSync(path.join(WEB, "fixtures", name + ".json"), "utf8"));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

/** Thousands of events: many short answers and file reads, as a very long run would leave behind. */
function longEvents(count) {
  const out = [];
  for (let i = 0; out.length < count; i++) {
    if (i % 120 === 0) out.push(["user.message", { text: "Next: tidy part " + (i / 120 + 1) }], ["turn.started", { turnId: "t" + i }]);
    else if (i % 30 < 15) out.push(["message.delta", { role: "agent", messageId: "m" + Math.floor(i / 30), text: "word" + (i % 30) + " " }]);
    else out.push(["tool.call", { tool: { toolCallId: "x" + i, kind: "read", rawInput: { path: "src/file" + i + ".ts" }, status: "completed" } }]);
  }
  return out.slice(0, count);
}

const FILES = ["src/app.ts", "src/App.test.ts", "src/routes.ts", "docs/app-notes.md", "types.ts", "README.md"];

export function fixtureServer() {
  const base = read("_base");
  const clients = new Set();
  let fixture, events, sessions, connections, learned, settings, projects, tools;

  function use(name) {
    fixture = read(name);
    projects = structuredClone(fixture.projects ?? base.projects);
    const now = Date.now();
    const raw = fixture.generate ? longEvents(fixture.generate) : fixture.events;
    events = raw.map(([type, data], i) => ({
      seq: i + 1,
      at: now - (raw.length - i) * (fixture.generate ? 200 : 2500),
      sessionId: "s1",
      type,
      data: { ...data, ...(typeof data.startedAt === "number" ? { startedAt: now + data.startedAt } : {}), ...(typeof data.endedAt === "number" ? { endedAt: now + data.endedAt } : {}) },
    }));
    const rec = (id, projectId, title, status, age, extra = {}) => ({ id, projectId, title, status, createdAt: now - age * 1000, updatedAt: now - age * 1000, turns: 1, mode: "auto", model: "gpt-6-luna", ...extra });
    sessions = [
      rec("s1", "p1", fixture.title, fixture.status, 0, { turns: events.length ? 1 : 0, mode: fixture.mode || "auto", model: fixture.model || "gpt-6-luna", connection: fixture.connection || "chatgpt", effort: "high" }),
      ...(fixture.others ?? base.others).map((o) => rec(o.id, o.projectId, o.title, o.status, o.age)),
    ];
    if (fixture.noProjects) {
      projects = [];
      sessions = sessions.slice(0, 1).map((s) => ({ ...s, projectId: "p-none", noProject: true }));
    }
    if (fixture.fresh) {
      projects = [];
      sessions = [];
    }
    learned = { ...structuredClone(base.learned), practising: fixture.practising ?? null, ...(fixture.learned === "nothing" ? { rules: [] } : {}) };
    settings = { ...base.settings };
    tools = structuredClone(base.tools);
    connections = structuredClone(base.connections[fixture.connections || "default"]);
    for (const c of connections) for (const u of c.usage || []) u.resetsAt = new Date(now + Number(u.resetsAt) * 1000).toISOString();
  }

  const shell = standInShell();
  const send = (ev) => clients.forEach((res) => res.write("event: fleet\ndata: " + JSON.stringify(ev) + "\n\n"));
  function emit(type, data, sessionId = "s1") {
    const ev = { seq: (events.at(-1)?.seq || 0) + 1, at: Date.now(), sessionId, type, data };
    events.push(ev);
    // As the real one: what it says about a run is what it answers with from then on.
    if (type === "session.created") sessions.push(data.session);
    if (type === "session.updated" && data.session) Object.assign(sessions.find((s) => s.id === data.session.id) ?? {}, data.session);
    send(ev);
  }

  const state = () => ({ app: { name: "Stolos", version: "0.11.0" }, projects, sessions, settings, home: base.home });

  async function api(method, url, body) {
    const p = url.pathname.split("/").filter(Boolean).slice(1);
    if (url.pathname === "/api/state") return state();
    if (url.pathname === "/api/connections") return { connections };
    if (url.pathname === "/api/settings") return { settings: Object.assign(settings, body) };
    if (url.pathname === "/api/tools" && method === "GET") return { tools };
    if (p[0] === "tools" && method === "POST") {
      const tool = tools.find((x) => x.name === p[1]);
      if (tool) tool.use = body.use;
      return { ok: true, use: body.use };
    }
    if (p[0] === "learned") {
      if (p[2] === "forget") learned.rules = learned.rules.filter((r) => r.id !== p[1]);
      if (p[2] === "everywhere") learned.rules = learned.rules.map((r) => (r.id === p[1] ? { ...r, projectId: null, everywhere: undefined } : r));
      if (method === "POST") send({ seq: 0, at: Date.now(), type: "learned.updated", data: learned });
      return method === "POST" ? { ok: true } : learned;
    }
    if (url.pathname === "/api/skills") return { skills: base.skills, commands: base.commands ?? [] };
    // The real one ranks better; this is enough to drive the list.
    if (p[0] === "projects" && p[2] === "files") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const named = (f) => f.split("/").pop().toLowerCase().startsWith(q);
      return { files: FILES.filter((f) => f.toLowerCase().includes(q)).sort((a, b) => named(b) - named(a)) };
    }
    if (url.pathname === "/api/projects/for") {
      const text = (url.searchParams.get("text") || "").toLowerCase();
      const known = [...projects.map((x) => ({ name: x.name, path: x.path })), { name: "Kairos", path: "/home/you/Work/kairos" }];
      const hit = known.find((k) => new RegExp("(^|[^a-z0-9])" + k.name.toLowerCase().replace(/[-\s]+/g, "[\\s-]*") + "([^a-z0-9]|$)").test(text));
      return { project: hit || null };
    }
    if (url.pathname === "/api/projects" && method === "POST") {
      let added = projects.find((x) => x.path === body.path);
      if (!added) {
        added = { id: "p" + (projects.length + 1), name: body.path.split("/").pop(), path: body.path, addedAt: Date.now() };
        projects.push(added);
      }
      return { project: added, state: state() };
    }
    if (url.pathname === "/api/sessions" && method === "POST") {
      const made = { id: "n" + (sessions.length + 1), projectId: body.projectId ?? "p-none", ...(body.projectId ? {} : { noProject: true }), title: "", createdAt: Date.now(), updatedAt: Date.now(), turns: 0, status: "idle", mode: "auto", model: "gpt-6-luna" };
      sessions.unshift(made);
      return { session: made };
    }
    if (p[0] === "projects" && p[2] === "next" && method === "GET") return { points: fixture.next ?? [] };
    if (url.pathname === "/api/search/runs") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      return { results: base.said.filter((h) => h.snippet.toLowerCase().includes(q)) };
    }
    if (p[0] === "connections") {
      const c = connections.find((x) => x.id === p[1]);
      if (p[2] === "forget") return Object.assign(c, { state: "needs-key", models: [] });
      // As the real server: a refused key is a normal answer that says why.
      if (body.key !== "good-key") return { ...c, state: "error", note: "That key was not accepted." };
      return Object.assign(c, { state: "ready", models: base.connections["go-ready"][1].models });
    }
    if (url.pathname === "/api/fs/list") return { path: "/home/you", home: "/home/you", parent: null, dirs: ["Desktop", "Documents", "Work"].map((name) => ({ name, path: "/home/you/" + name })) };
    if (p[0] !== "sessions") return { ok: true };
    const [, id, action, name] = p;
    if (action === "terminal") return shell.tell(name, body);
    if (!id) return { session: sessions[0] };
    if (method === "GET") {
      const session = sessions.find((s) => s.id === id);
      const page = Number(process.env.PAGE) || 800;
      const mine = events.filter((e) => e.sessionId === id);
      if (!action) return { session, preview: BASE, events: mine.slice(-page), metaEvents: [], paging: { hasEarlier: id === "s1" && events.length > page } };
      if (action === "events") {
        const older = events.filter((e) => e.seq < Number(url.searchParams.get("before")));
        return { events: older.slice(-800), paging: { hasEarlier: older.length > 800 } };
      }
      if (action === "changes") return { files: base.files };
      if (action === "diff") return { ...base.diff, path: url.searchParams.get("path") };
      if (action === "helpers") return { steps: base.helperSteps[decodeURIComponent(name)] || [] };
    }
    if (action === "attach") return { configOptions: base.config };
    if (action === "again") {
      const session = sessions.find((s) => s.id === id);
      Object.assign(session, { updatedAt: Date.now() });
      emit("session.updated", { session }, id);
    }
    if (action === "seen") {
      const session = sessions.find((s) => s.id === id);
      Object.assign(session, { unseen: false });
      emit("session.updated", { session }, id);
    }
    // As the real server: a pick is on the run at once.
    if (action === "model" || action === "config") {
      const session = sessions.find((s) => s.id === id);
      Object.assign(session, action === "model" ? body : { [body.configId]: body.value });
      emit("session.updated", { session }, id);
    }
    if (action === "open-port") return { port: body.port === 5199 ? server.address().port : null };
    if (action === "answer") emit("ask.done", { id: body.id, choice: body.choice, text: body.text, by: "you" });
    if (action === "prompt") {
      emit("user.message", { text: body.text, images: body.images }, id);
      emit("turn.started", { turnId: "t" + events.length }, id);
    }
    // As the real one: the run has the new model from now on.
    if (action === "model") Object.assign(sessions.find((s) => s.id === id), { connection: body.connection, model: body.model, ...(body.effort ? { effort: body.effort } : {}) });
    // As the real one: an addition gets its own name, and here it is taken at once.
    if (action === "steer") {
      const added = "add" + events.length;
      emit("turn.steered", { text: body.text, id: added, images: body.images }, id);
      emit("turn.taken", { ids: [added] }, id);
    }
    if (action === "takeback") emit("turn.withdrawn", { id: body.id }, id);
    // As the real one: it says that it began, and answers when it is done.
    if (action === "compact") {
      emit("notice", { text: "Summing up the chat so it can go on.", tone: "info", about: "memory" }, id);
      await new Promise((resolve) => setTimeout(resolve, 1200));
      emit("notice", { text: "Summed up. It goes on from here.", tone: "info", about: "memory", summed: true }, id);
    }
    if (action === "cancel") emit("turn.ended", { stopReason: "cancelled" }, id);
    // As the real one: it answers when the check is over.
    if (action === "check") {
      const { data } = events.findLast((e) => e.type === "result");
      const check = { id: "now" + events.length, turnId: data.turnId, by: "stolos", when: "after", command: "npm test" };
      emit("check", { ...check, state: "running", line: "" });
      await new Promise((resolve) => setTimeout(resolve, 400));
      emit("check", { ...check, state: "passed", line: "26 tests passed", tail: "26 passed" });
      emit("result", { ...data, word: "VERIFIED", line: "26 tests passed", reason: undefined });
    }
    if (action === "undo") {
      const result = events.findLast((e) => e.type === "result" && e.data.turnId === body.turnId).data;
      emit("result", { ...result, undo: { ready: false, done: { restored: ["src/dates.ts"], kept: [{ path: "test/dates.test.ts", why: "you changed it since" }] } } });
    }
    return { ok: true };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/api/sessions/s1/pictures/000001.png") {
      res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" }).end(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
      return;
    }
    if (url.pathname === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("retry: 100\nevent: hello\ndata: {}\n\n");
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    if (url.pathname.endsWith("/terminal/stream")) return shell.stream(req, res);
    if (url.pathname.startsWith("/api/")) {
      let text = "";
      for await (const chunk of req) text += chunk;
      try {
        const out = await api(req.method, url, text ? JSON.parse(text) : {});
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out));
      } catch (e) {
        res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: e.message }));
      }
      return;
    }
    const made = standIn(url.pathname);
    if (made) return void res.writeHead(200, { "content-type": TYPES[path.extname(url.pathname)] }).end(made);
    let file = path.join(DIST, path.normalize(url.pathname));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" }).end(fs.readFileSync(file));
  });

  return {
    use,
    emit,
    /** The connection is gone; what happens before the page is back it only finds in the log. */
    drop: () => {
      for (const res of clients) res.destroy();
      clients.clear();
    },
    listen: (port = 0) => new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve("http://127.0.0.1:" + server.address().port + "/"))),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

if (process.argv[1] === import.meta.filename) {
  const s = fixtureServer();
  s.use(process.argv[2] || "fix-verified");
  console.log(await s.listen(Number(process.env.PORT) || 0));
}
