// Whether a page on this computer lets itself be shown inside the app, read from its own answer. A page that forbids
// it would be a white box there, so the app says so beforehand. Only addresses on this computer are ever asked.
const HERE = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);
const WAIT_MS = 3000;
const HOPS = 5;

/** A policy that names who may frame a page is what counts; without one, the older header does. */
function allows(headers: Headers, app: string): boolean {
  const ours = new URL(app).host;
  const named = (headers.get("content-security-policy") ?? "")
    .split(",")
    .map((policy) => policy.split(";").map((d) => d.trim().split(/\s+/)).find((d) => d[0]!.toLowerCase() === "frame-ancestors"))
    .filter((directive) => directive !== undefined);
  if (!named.length) return !/\b(deny|sameorigin)\b/i.test(headers.get("x-frame-options") ?? "");
  const us = new Set(["*", "http:", app, ours, app.replace(/:\d+$/, ":*"), ours.replace(/:\d+$/, ":*")]);
  return named.every((directive) => directive.slice(1).some((source) => us.has(source)));
}

/** `address` as he gave it, answered at `port` of this computer; `app` is where the app itself is. */
export async function framable(address: string, port: number, app: string): Promise<boolean> {
  const itself = new URL(app).port;
  const signal = AbortSignal.timeout(WAIT_MS);
  try {
    let url = new URL(address);
    url.port = String(port);
    for (let hop = 0; hop < HOPS; hop++) {
      if (!HERE.has(url.hostname) || !/^https?:$/.test(url.protocol) || url.port === itself) return false;
      if (url.hostname === "0.0.0.0") url.hostname = "localhost";
      // A certificate of its own is refused here, as a frame would refuse it.
      const answer = await fetch(url, { redirect: "manual", signal, headers: { accept: "text/html" } });
      void answer.body?.cancel().catch(() => {});
      const next = answer.status >= 300 && answer.status < 400 ? answer.headers.get("location") : null;
      if (!next) return allows(answer.headers, app);
      url = new URL(next, url);
    }
  } catch {}
  return false;
}