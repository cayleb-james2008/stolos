// The page in which the app shows a server of this computer (Preview). The app's own window frames nothing but its own
// address: that is what stops a page the agent wrote there from moving its frame to another service. This one page may
// frame them, and it does so only for the app, which tells it where by message.
import type http from "node:http";

const POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
  "frame-src http://127.0.0.1:* http://localhost:*; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

// What a dev page needs. "allow-same-origin" keeps its own origin, never Stolos's: that port is refused.
export const FRAME_PAGE = `<!doctype html>
<meta charset="utf-8">
<style>html,body{height:100%;margin:0;background:#fff}iframe{display:block;width:100%;height:100%;border:0}</style>
<script>
addEventListener("message", function open(event) {
  if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== "stolos:page") return;
  const url = new URL(event.data.url);
  if (!/^https?:$/.test(url.protocol) || !["127.0.0.1", "localhost"].includes(url.hostname) || url.port === location.port) return;
  removeEventListener("message", open);
  const page = document.createElement("iframe");
  page.title = "The page";
  page.setAttribute("sandbox", "allow-scripts allow-forms allow-same-origin allow-popups allow-modals allow-downloads");
  page.src = url.href;
  document.body.append(page);
});
</script>
`;

export function servePageFrame(req: http.IncomingMessage, res: http.ServerResponse): void {
  const read = req.method === "GET" || req.method === "HEAD";
  res.writeHead(read ? 200 : 405, {
    "content-type": "text/html; charset=utf-8",
    "content-length": read ? Buffer.byteLength(FRAME_PAGE) : 0,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": POLICY,
  });
  res.end(req.method === "GET" ? FRAME_PAGE : undefined);
}