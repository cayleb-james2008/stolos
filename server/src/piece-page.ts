// The empty page in which the app shows HTML the agent wrote into a reply. It has no network at all:
// the HTML arrives by message from the app and only its height goes back.
import type http from "node:http";

const POLICY = "sandbox allow-scripts allow-forms allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; " +
  "style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-ancestors 'self'";

const PAGE = `<!doctype html>
<meta charset="utf-8">
<script>
(() => {
  const style = "<style>:root{color-scheme:light;--ink:#16181d;--muted:#555b67;--line:#e2e4e8;--accent:#2257d6;--good:#1c9a6c;--warn:#c98208;--bad:#d5343f}" +
    ":root[data-theme=dark]{color-scheme:dark;--ink:#ebecee;--muted:#a6abb5;--line:#2b2e33;--accent:#86a8ff;--good:#35b886;--warn:#eda72c;--bad:#f0616c}" +
    "html{background:transparent;color:var(--ink)}body{margin:0;font:14px/20px Geist,system-ui,sans-serif}" +
    "::-webkit-scrollbar{width:6px;height:6px}::-webkit-scrollbar-thumb{border-radius:3px;background:var(--line)}::-webkit-scrollbar-button{display:none}</style>";
  function receive(event) {
    const message = event.data;
    if (event.source !== window.parent || message?.type !== "stolos:piece" || typeof message.html !== "string") return;
    removeEventListener("message", receive);
    const theme = message.theme === "dark" ? "dark" : "light";
    // Writing the document anew runs its scripts and load handlers as on any page.
    document.open();
    document.write('<!doctype html><html data-theme="' + theme + '"><meta charset="utf-8">' + style + message.html);
    document.close();
    let sent = -1;
    new ResizeObserver(() => {
      const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
      if (height !== sent) window.parent.postMessage({ type: "stolos:height", height: (sent = height) }, "*");
    }).observe(document.documentElement);
  }
  addEventListener("message", receive);
})();
</script>
`;

export function servePiece(req: http.IncomingMessage, res: http.ServerResponse): void {
  const read = req.method === "GET" || req.method === "HEAD";
  res.writeHead(read ? 200 : 405, {
    "content-type": "text/html; charset=utf-8",
    "content-length": read ? Buffer.byteLength(PAGE) : 0,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": POLICY,
  });
  res.end(req.method === "GET" ? PAGE : undefined);
}
