// Shared helpers for the hard use suite runner: loopback API, isolated free ports,
// permission clicks the way the owner does, and full event-log paging.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

export function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else fs.copyFileSync(src, dst);
  }
}

export function createApi(base) {
  return async (method, pathname, body) => {
    const res = await fetch(base + pathname, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json
    }
    if (!res.ok) throw new Error(method + " " + pathname + " -> " + res.status + " " + ((json && json.error) || text));
    return json;
  };
}

export async function waitHealthy(base, daemon, logTail) {
  for (let i = 0; i < 120; i++) {
    if (daemon.exitCode !== null) throw new Error("isolated daemon exited early: " + logTail.join(" | "));
    try {
      if ((await fetch(base + "/api/health")).ok) return;
    } catch {
      // still starting
    }
    await sleep(150);
  }
  throw new Error("isolated daemon did not become healthy on " + base);
}

function allowOnceOption(options) {
  if (!Array.isArray(options)) return "allow_once";
  const match =
    options.find((o) => o && o.kind === "allow_once") ||
    options.find((o) => o && /^allow/.test(String(o.optionId || ""))) ||
    options[0];
  return (match && match.optionId) || "allow_once";
}

export async function clickPermission(api, sessionId, data) {
  const doorClass = String(data?.doorClass || "");
  const requestId = String(data?.requestId || "");
  const raw = data?.tool?.rawInput || {};
  const detail = {
    doorClass: doorClass || "unknown",
    tool: String(data?.tool?.name || "unknown"),
    target: String(raw.command || raw.path || data?.tool?.title || "").slice(0, 200),
    reason: String(data?.doorReason || "").slice(0, 200),
  };
  if (doorClass === "reversible" || doorClass === "read-only") {
    try {
      await api("POST", "/api/sessions/" + sessionId + "/permission", { requestId, grantReversible: true });
      return { ...detail, action: "grant_reversible_for_turn" };
    } catch {
      // fall through to allow once if the turn grant is refused
    }
  }
  await api("POST", "/api/sessions/" + sessionId + "/permission", { requestId, optionId: allowOnceOption(data?.options) });
  return { ...detail, action: "allow_once" };
}

/** Page backward through the bounded session event API and return every event once, in seq order. */
export async function fetchAllEvents(api, sessionId) {
  const map = new Map();
  let before = null;
  for (let i = 0; i < 30; i++) {
    const query = "?limit=1000" + (before ? "&before=" + before : "");
    const page = await api("GET", "/api/sessions/" + sessionId + "/events" + query);
    for (const ev of [...(page.metaEvents || []), ...(page.events || [])]) {
      if (ev && Number.isFinite(ev.seq) && !map.has(ev.seq)) map.set(ev.seq, ev);
    }
    if (!page.paging?.hasEarlier || !page.paging?.oldestSeq) break;
    before = page.paging.oldestSeq;
  }
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}
