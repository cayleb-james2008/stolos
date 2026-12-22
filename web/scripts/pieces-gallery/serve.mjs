// The built page, plus the stand-ins.
import fs from "node:fs";
import path from "node:path";
import { standIn } from "../stand-ins.mjs";

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

export const serve = (root) => (req, res) => {
  const { pathname } = new URL(req.url, "http://x");
  const name = decodeURIComponent(pathname).slice(1) || "index.html";
  const file = path.join(root, name);
  const body = standIn(pathname) ?? (file.startsWith(root) && fs.existsSync(file) ? fs.readFileSync(file) : undefined);
  res.writeHead(body === undefined ? 404 : 200, { "content-type": types[path.extname(name)] ?? "application/octet-stream" });
  res.end(body);
};