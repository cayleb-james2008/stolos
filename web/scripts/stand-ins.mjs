// Stand-ins for what only the real server serves: /piece.html, /page-frame.html, the files of a project and a shell.
import { FRAME_PAGE } from "../../server/src/page-frame.ts";

// Like the real one: it takes one message and writes the document anew, which loads the frame a second time.
const piece = '<!doctype html><meta charset="utf-8"><script>addEventListener("message",function hear(e){if(e.data.type!=="stolos:piece")return;removeEventListener("message",hear);document.open();document.write("<!doctype html><style>:root{color-scheme:"+e.data.theme+"}</style><body style=\\"color-scheme:light dark;margin:0;font:14px system-ui;color:"+(e.data.theme==="dark"?"#ebecee":"#16181d")+"\\">"+e.data.html);document.close();parent.postMessage({type:"stolos:height",height:Math.ceil(document.documentElement.getBoundingClientRect().height)},"*")})</script>';

const picture = (w, h) => {
  const rows = Array.from({ length: Math.floor((h - 90) / 44) }, (_, i) => '<rect x="24" y="' + (70 + i * 44) + '" width="' + (w - 48) * (0.9 - (i % 3) * 0.18) + '" height="24" rx="6" fill="#d5d8de"/>').join("");
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="100%" height="100%" fill="#eef0f3"/><rect x="24" y="24" width="' + w / 3 + '" height="20" rx="6" fill="#8b92a0"/>' + rows + "</svg>";
};
const demo = '<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#fff;color:#16181d"><main style="padding:48px 32px"><h1 style="margin:0 0 8px">Quiet software</h1><p style="color:#555b67">A page from the project, running in a frame.</p><button style="padding:10px 16px;border:0;border-radius:8px;background:#16181d;color:#fff">Try it</button></main>';
const cards = Object.fromEntries(Array.from({ length: 17 }, (_, i) => ["shots/card-" + (i + 1) + ".svg", picture([480, 360, 420][i % 3], [640, 480, 560][i % 3])]));
const files = { "shots/wide.svg": picture(960, 540), "shots/tall.svg": picture(390, 700), "shots/square.svg": picture(500, 500), ...cards, "demo/index.html": demo };

export const BASE = "/preview/demo/";
/** The stand-in for a path, or undefined. */
export const standIn = (pathname) => (pathname === "/piece.html" ? piece : pathname === "/page-frame.html" ? FRAME_PAGE : pathname.startsWith(BASE) ? files[decodeURIComponent(pathname.slice(BASE.length))] : undefined);
/** A shell like the real one's for one run: "sleep" goes on until he ends it, and what follows waits for it. */
export function standInShell() {
  let jobs = [];
  let seen = 0;
  const lookers = new Set();
  const frame = (event, data) => lookers.forEach((res) => res.write("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n"));
  const next = () => {
    const job = jobs[0];
    if (!job || job.startedAt) return frame("jobs", jobs);
    job.startedAt = Date.now();
    frame("jobs", jobs);
    if (!job.command.startsWith("sleep")) end(job.n, "ran " + job.command);
  };
  const end = (n, said) => {
    if (said) frame("output", { stream: "stdout", data: said + "\n", n: ++seen });
    jobs = jobs.filter((job) => job.n !== n);
    next();
  };
  return {
    stream(req, res) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      lookers.add(res);
      req.on("close", () => lookers.delete(res));
      res.write('event: ready\ndata: {"pid":7}\n\n');
      res.write("event: jobs\ndata: " + JSON.stringify(jobs) + "\n\n");
    },
    tell(what, body) {
      if (what === "input") {
        jobs.push({ n: body.job, command: body.command });
        next();
      } else if (what === "interrupt") end(body.job);
      else if (what === "give") end(body.job, "answered with " + jobs.find((job) => job.n === body.job)?.command);
      return { ok: true };
    },
  };
}
