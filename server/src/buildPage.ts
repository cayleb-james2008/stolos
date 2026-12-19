/** Plain-language page served at the root when the web build (web/dist) is missing,
 *  so a first run before `npm run build` gets instructions instead of a JSON 404. */
export function missingBuildBody(): string {
  return (
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
    "<title>Fleet IDE — web build missing</title>" +
    "<style>body{font-family:system-ui,sans-serif;margin:3rem auto;max-width:34rem;padding:0 1rem;line-height:1.5}code{background:#eee;padding:.1em .3em;border-radius:.25em}</style></head>" +
    "<body><h1>Fleet IDE is running, but the web screen is not built yet</h1>" +
    "<p>The daemon is up. It has no screen to serve until the web app is built. From the Fleet IDE project folder, run:</p>" +
    "<p><code>npm --prefix web ci</code> then <code>npm run build</code></p>" +
    "<p>Then reload this page.</p></body></html>"
  );
}
