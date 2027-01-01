// A page on this computer may stand inside the app. It is another site there: it gets nothing from Stolos, and
// `open-port` says in advance when a page would not let itself be framed.
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { which } from "../src/box.ts";
import { boot, request } from "./server-kit.ts";

const listen = async (server: net.Server) => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return (server.address() as net.AddressInfo).port;
};

test("only the page made for it frames a server on this computer, and such a server gets nothing from Stolos", async () => {
  const { runs, server, port } = await boot();
  try {
    const host = "127.0.0.1:" + port;
    const policy = async (url: string) => String((await request(port, "GET", url, { headers: { host } })).headers["content-security-policy"]);
    const directive = (text: string, name: string) => text.split(";").map((d) => d.trim()).find((d) => d.startsWith(name + " "));
    const app = await policy("/");
    assert.equal(directive(app, "frame-src"), "frame-src 'self'", "a page the agent wrote in the window could move to another service");
    assert.equal(directive(app, "frame-ancestors"), "frame-ancestors 'none'");
    const between = await policy("/page-frame.html");
    assert.equal(directive(between, "frame-src"), "frame-src http://127.0.0.1:* http://localhost:*");
    assert.equal(directive(between, "default-src"), "default-src 'none'");
    assert.equal(directive(between, "frame-ancestors"), "frame-ancestors 'self'");
    // A page at another port of this computer is the same site and another origin.
    const theirs = { host, origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-site" };
    const unsigned = { host, "sec-fetch-site": "same-site" };
    for (const headers of [theirs, unsigned]) {
      assert.equal((await request(port, "GET", "/api/state", { headers })).status, 403, "it can read");
      assert.equal((await request(port, "POST", "/api/projects", { headers: { ...headers, "content-type": "application/json" }, body: "{}" })).status, 403, "it can write");
      assert.equal((await request(port, "GET", "/", { headers })).status, 403, "it can put Stolos in a frame");
      assert.equal((await request(port, "GET", "/page-frame.html", { headers })).status, 403, "it can have the page that frames servers");
    }
  } finally {
    await runs.dispose();
    server.close();
  }
});

// A page's own answer says whether it may be framed. The run's box is not asked: these servers run outside one.
test("open-port says when a page would refuse to be shown inside the app", { skip: !which("pesto") }, async () => {
  const ctx = await boot();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-frame-"));
  const host = "127.0.0.1:" + ctx.port;
  const post = async (url: string, body: unknown) => JSON.parse((await request(ctx.port, "POST", url, { headers: { host, "content-type": "application/json" }, body: JSON.stringify(body) })).text);
  const answers: Record<string, [number, Record<string, string>]> = {
    "/": [200, {}],
    "/missing": [404, {}],
    "/deny": [200, { "x-frame-options": "DENY" }],
    "/same": [200, { "x-frame-options": "SAMEORIGIN" }],
    "/ancestors": [200, { "content-security-policy": "default-src 'self'; frame-ancestors 'self'" }],
    "/none": [200, { "content-security-policy": "frame-ancestors 'none'" }],
    // Where a policy names who may frame, the older header is not read.
    "/anyone": [200, { "content-security-policy": "frame-ancestors *", "x-frame-options": "DENY" }],
    "/us": [200, { "content-security-policy": `frame-ancestors 'self' http://${host}` }],
    "/onward": [302, { location: "/deny" }],
    "/home": [302, { location: "/" }],
    "/out": [302, { location: "https://example.com/" }],
    "/stolos": [302, { location: `http://${host}/` }],
  };
  const page = http.createServer((req, res) => res.writeHead(...(answers[req.url!] ?? [404, {}])).end("<p>page</p>"));
  const dumb = net.createServer((socket) => {
    socket.on("error", () => {});
    setTimeout(() => socket.end("not a web page\r\n"), 500);
  });
  try {
    const project = (await post("/api/projects", { path: folder })).project.id;
    const id = (await post("/api/sessions", { projectId: project })).session.id;
    const at = await listen(page);
    const ask = (route: string, on = at) => post(`/api/sessions/${id}/open-port`, { port: on, url: `http://localhost:${on}${route}` });
    for (const route of ["/", "/missing", "/anyone", "/us", "/home"]) assert.deepEqual(await ask(route), { port: at, framed: true }, route);
    for (const route of ["/deny", "/same", "/ancestors", "/none", "/onward", "/out", "/stolos"]) assert.deepEqual(await ask(route), { port: at, framed: false }, route);
    const other = await listen(dumb);
    assert.deepEqual(await ask("/", other), { port: other, framed: false }, "what does not speak the web is shown as a page");
    // Without an address it answers as before.
    assert.deepEqual(await post(`/api/sessions/${id}/open-port`, { port: at }), { port: at });
  } finally {
    await ctx.runs.dispose();
    page.close();
    dumb.close();
    ctx.server.closeAllConnections();
    ctx.server.close();
    for (const dir of [folder, ctx.dir]) fs.rmSync(dir, { recursive: true, force: true });
  }
});