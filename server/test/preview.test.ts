import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { openInside } from "../src/preview-files.ts";
import { project, raw, write } from "./preview-kit.ts";
import { DATA_NAMES, ENV_NAMES, KEY_FOLDERS, KEY_NAMES } from "./secret-names.ts";
import { request } from "./server-kit.ts";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452ff00fe", "hex");

async function setup(t: import("node:test").TestContext) {
  const p = await project();
  t.after(p.close);
  const get = (url: string, headers: Record<string, string> = {}, method = "GET") =>
    raw(p.port, method, url, { host: "127.0.0.1:" + p.port, ...headers });
  return { ...p, get };
}

test("the session says where the project's preview is, one token per project", async (t) => {
  const p = await setup(t);
  assert.match(p.base, /^\/preview\/[A-Za-z0-9_-]{22}\/$/);
  const again = await p.get("/api/sessions/ses_prev");
  assert.equal(JSON.parse(again.text).preview, p.base);
  const other = await project();
  t.after(other.close);
  assert.notEqual(other.base, p.base);
});

test("a picture, a page with its style and script, and a folder are served with the policy", async (t) => {
  const p = await setup(t);
  write(p.folder, "shot.png", PNG);
  write(p.folder, "site/index.html", '<link rel=stylesheet href=a.css><script type=module src=m.js></script>');
  write(p.folder, "site/a.css", "body{color:red}");
  write(p.folder, "site/m.js", "export {}");
  write(p.folder, "site/data.bin", "x");

  const png = await p.get(p.base + "shot.png");
  assert.equal(png.status, 200);
  assert.deepEqual(png.body, PNG);
  assert.equal(png.headers["content-type"], "image/png");
  assert.equal(png.headers["content-length"], String(PNG.length));
  assert.equal(png.headers["cache-control"], "no-store");
  assert.equal(png.headers["x-content-type-options"], "nosniff");
  assert.equal(png.headers["referrer-policy"], "no-referrer");
  assert.equal(png.headers["access-control-allow-origin"], "*");
  const self = "http://127.0.0.1:" + p.port + p.base;
  assert.equal(
    png.headers["content-security-policy"],
    "sandbox allow-scripts allow-forms allow-pointer-lock; default-src " + self +
      " https: data: blob: 'unsafe-inline' 'unsafe-eval'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
  );
  const named = await raw(p.port, "GET", p.base + "shot.png", { host: "localhost:" + p.port });
  assert.match(String(named.headers["content-security-policy"]), new RegExp("default-src http://localhost:" + p.port + "/preview/"));

  assert.match((await p.get(p.base + "site/a.css")).headers["content-type"]!, /^text\/css/);
  assert.match((await p.get(p.base + "site/m.js")).headers["content-type"]!, /^text\/javascript/);
  assert.equal((await p.get(p.base + "site/data.bin")).headers["content-type"], "application/octet-stream");
  const folder = await p.get(p.base + "site/");
  assert.equal(folder.status, 200);
  assert.match(folder.text, /a\.css/);
  assert.match(folder.headers["content-type"]!, /^text\/html/);
  // Without the slash the page's own relative addresses would miss the folder.
  const bare = await p.get(p.base + "site");
  assert.equal(bare.status, 308);
  assert.equal(bare.headers.location, p.base + "site/");
  const head = await p.get(p.base + "shot.png?v=2", {}, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.headers["content-length"], String(PNG.length));
  assert.equal(head.body.length, 0);
});

test("one range of a file, and 416 for a bad one", async (t) => {
  const p = await setup(t);
  write(p.folder, "a.mp4", "0123456789");
  const cases: [string, string, string][] = [["bytes=2-4", "234", "bytes 2-4/10"], ["bytes=7-", "789", "bytes 7-9/10"], ["bytes=-3", "789", "bytes 7-9/10"], ["bytes=8-99", "89", "bytes 8-9/10"]];
  for (const [range, body, content] of cases) {
    const res = await p.get(p.base + "a.mp4", { range });
    assert.deepEqual([res.status, res.text, res.headers["content-range"]], [206, body, content], range);
    assert.equal(res.headers["content-type"], "video/mp4");
  }
  for (const range of ["bytes=10-", "bytes=5-2", "bytes=-0", "bytes=a-b", "bytes=0-1,3-4", "items=0-1", "bytes=-"]) {
    const res = await p.get(p.base + "a.mp4", { range });
    assert.deepEqual([res.status, res.headers["content-range"], res.text], [416, "bytes */10", ""], range);
  }
});

test("nothing outside the project, hidden, secret or special is served", async (t) => {
  const p = await setup(t);
  const outside = path.join(p.dir, "outside");
  write(outside, "note.txt", "OUTSIDE");
  write(p.folder, "ok.txt", "ok");
  write(p.folder, ".hidden", "INSIDE");
  write(p.folder, ".git/config", "INSIDE");
  write(p.folder, "sub/.well/x.txt", "INSIDE");
  const secrets = [...ENV_NAMES, ...KEY_NAMES, ...DATA_NAMES, ...KEY_FOLDERS.map((f) => f + "/notes.txt")];
  for (const name of secrets) write(p.folder, name, "INSIDE");
  fs.symlinkSync(path.join(outside, "note.txt"), path.join(p.folder, "link.txt"));
  fs.symlinkSync(outside, path.join(p.folder, "linkdir"));
  // Ordinary names that lead to a hidden or secret file of the project.
  fs.symlinkSync(path.join(p.folder, ".hidden"), path.join(p.folder, "plain.txt"));
  fs.symlinkSync(path.join(p.folder, KEY_NAMES[0]!), path.join(p.folder, "open.txt"));
  execFileSync("mkfifo", [path.join(p.folder, "pipe")]);
  const socket = net.createServer();
  await new Promise<void>((resolve) => socket.listen(path.join(p.folder, "sock"), resolve));
  t.after(() => socket.close());

  assert.equal((await p.get(p.base + "ok.txt")).text, "ok");
  const enc = (name: string) => name.split("/").map(encodeURIComponent).join("/");
  const token = p.base.split("/")[2]!;
  const refused = [
    "/preview/" + "A".repeat(22) + "/ok.txt", "/preview/nope/ok.txt", "/preview/" + token, "/preview/",
    p.base + "../outside/note.txt", p.base + "%2e%2e/outside/note.txt", p.base + "..%2foutside%2fnote.txt",
    p.base + "%2e%2e%2f%2e%2e%2fetc%2fpasswd", p.base + "/etc/passwd", p.base + "%2Fetc%2Fpasswd",
    p.base + encodeURIComponent(path.join(outside, "note.txt")), p.base + "a%00.txt", p.base + "%E0%A4%A",
    p.base + "link.txt", p.base + "linkdir/note.txt", p.base + "linkdir/", p.base + "linkdir",
    p.base + ".hidden", p.base + "%2ehidden", p.base + ".git/config", p.base + "sub/.well/x.txt", p.base + "plain.txt", p.base + "open.txt",
    p.base + "pipe", p.base + "sock", p.base + "ok.txt/", p.base + "missing", p.base,
    ...secrets.map((name) => p.base + enc(name)),
  ];
  for (const url of refused) {
    const res = await p.get(url);
    assert.equal(res.status, 404, url);
    assert.doesNotMatch(res.text, /OUTSIDE|INSIDE|root:/, url);
    assert.equal(res.headers["x-content-type-options"], "nosniff", url);
    assert.match(String(res.headers["content-security-policy"]), /^sandbox /, url);
  }
});

test("a link put in place after the bound check still cannot lead outside", async (t) => {
  const p = await setup(t);
  const outside = path.join(p.dir, "outside");
  write(outside, "note.txt", "OUTSIDE");
  write(p.folder, "ok.txt", "ok");
  // What the opener is handed when a folder or file turns into a link just after it was resolved.
  fs.symlinkSync(outside, path.join(p.folder, "swapped"));
  fs.symlinkSync(path.join(outside, "note.txt"), path.join(p.folder, "late.txt"));
  assert.equal(openInside(path.join(p.folder, "swapped/note.txt")), null);
  assert.equal(openInside(path.join(p.folder, "late.txt")), null);
  const open = openInside(path.join(p.folder, "ok.txt"));
  assert.equal(open?.size, 2);
  fs.closeSync(open!.fd);
});

test("a file over 50 MB is refused, one at the limit is not", async (t) => {
  const p = await setup(t);
  const max = 50 * 1024 * 1024;
  for (const [name, size] of [["most.bin", max], ["over.bin", max + 1]] as const) {
    write(p.folder, name, "");
    fs.truncateSync(path.join(p.folder, name), size);
  }
  assert.equal((await p.get(p.base + "most.bin", {}, "HEAD")).status, 200);
  assert.equal((await p.get(p.base + "over.bin")).status, 413);
  assert.equal((await p.get(p.base + "over.bin", { range: "bytes=0-1" })).status, 413);
});

test("only reads of a preview pass the cross-site checks, and never the host check", async (t) => {
  const p = await setup(t);
  write(p.folder, "ok.txt", "ok");
  const sandboxed = { origin: "null", "sec-fetch-site": "cross-site" };
  for (const method of ["GET", "HEAD"]) assert.equal((await p.get(p.base + "ok.txt", sandboxed, method)).status, 200, method);
  assert.equal((await p.get(p.base + "ok.txt", {}, "POST")).status, 405);
  assert.equal((await p.get(p.base + "ok.txt", sandboxed, "POST")).status, 403);
  assert.equal((await p.get(p.base + "ok.txt", sandboxed, "OPTIONS")).status, 403);
  assert.equal((await raw(p.port, "GET", p.base + "ok.txt", { host: "evil.example:" + p.port })).status, 403);
  for (const headers of [{ "sec-fetch-site": "cross-site" }, { origin: "null" }] as Record<string, string>[]) {
    for (const url of ["/api/state", "/api/sessions/ses_prev", "/piece.html", "/", p.base + "../../api/state", p.base + "%2e%2e/%2e%2e/api/state"]) {
      assert.equal((await p.get(url, headers)).status, 403, url + " " + JSON.stringify(headers));
    }
  }
});

test("the piece page is fixed, sandboxed and without any network", async (t) => {
  const p = await setup(t);
  const res = await p.get("/piece.html");
  assert.equal(res.status, 200);
  assert.match(res.headers["content-type"]!, /^text\/html/);
  assert.equal(
    res.headers["content-security-policy"],
    "sandbox allow-scripts allow-forms allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-ancestors 'self'",
  );
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.match(res.text, /stolos:piece/);
  assert.equal((await p.get("/piece.html", {}, "HEAD")).body.length, 0);
  assert.equal((await p.get("/piece.html", {}, "POST")).status, 405);
});

test("the app's own page may frame its own address and show blob pictures, nothing more", async (t) => {
  const p = await setup(t);
  const res = await request(p.port, "GET", "/", { headers: { host: "127.0.0.1:" + p.port } });
  assert.equal(
    res.headers["content-security-policy"],
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  );
});
