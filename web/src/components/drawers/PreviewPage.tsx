// The page part of the Preview drawer. It is never white and silent: it shows the project's own page, or says what
// is at an address and what he can do. The app lets no other address into its own window (the policy in
// server/src/static-serving.ts), so a server on this computer opens in a window of its own.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ExternalLink, FileText, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { api, errText, sessionUrl } from "@/lib/api";
import { useCursorHere } from "@/lib/cursor";

/** What is under the field: a page of the project, or a few words about an address and the one thing to do. */
type Shown =
  | { kind: "nothing" }
  | { kind: "page"; path: string; round: number }
  | { kind: "silent"; asked: string; words: string }
  | { kind: "apart"; asked: string; url: string };

/** Allow only same-origin preview paths or loopback localhost URLs. */
export function isSafePreviewUrl(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (s.startsWith("/preview/")) return !s.includes("..");
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  } catch {
    return false;
  }
}

const there = (path: string) => fetch(path, { method: "HEAD" }).then((r) => r.ok, () => false);

export function PreviewPage({ sessionId, previewBase }: { sessionId: string; previewBase: string | null }) {
  const own = previewBase ? previewBase + "index.html" : null;
  const [input, setInput] = useState("");
  const [shown, setShown] = useState<Shown>({ kind: "nothing" });
  const [hasOwn, setHasOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Only the latest thing he asked for is shown, however late an earlier answer comes. */
  const latest = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  useCursorHere(field);

  // Another run has its own page, and nothing of the one before stays.
  useEffect(() => {
    latest.current++;
    setInput("");
    setShown({ kind: "nothing" });
    setHasOwn(false);
    setBusy(false);
    setError("");
    let here = true;
    if (own) void there(own).then((ok) => here && setHasOwn(ok));
    return () => {
      here = false;
    };
  }, [sessionId, own]);

  const open = async (asked: string) => {
    const mine = ++latest.current;
    const show = (next: Shown) => mine === latest.current && (setShown(next), setBusy(false));
    // Said or typed without "http://", it is still the same address.
    const address = /^(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(asked) ? "http://" + asked : asked;
    if (!isSafePreviewUrl(address)) return setError("Only an address on this computer, such as http://localhost:3000, can open here.");
    setError("");
    setBusy(true);
    if (address.startsWith("/preview/")) {
      const name = address.split("/").slice(3).join("/") || "This page";
      return void show((await there(address)) ? { kind: "page", path: address, round: mine } : { kind: "silent", asked: address, words: name + " is not there. Build it, then try again." });
    }
    try {
      const url = new URL(address);
      const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
      if (String(port) !== window.location.port) {
        const { port: here } = await api<{ port: number | null }>(sessionUrl(sessionId, "open-port"), { port });
        if (here === null) return void show({ kind: "silent", asked: address, words: "Nothing answers at " + address + ". Start it, then try again." });
        url.port = String(here);
      }
      show({ kind: "apart", asked: address, url: url.toString() });
    } catch (err) {
      if (mine === latest.current) {
        setBusy(false);
        setError(errText(err));
      }
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (input.trim()) void open(input.trim());
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form onSubmit={submit} className="flex shrink-0 items-center gap-2 border-b border-hairline p-2.5">
        <input ref={field} value={input} onChange={(e) => setInput(e.target.value)} aria-label="Address of a page" placeholder="Address of a page" spellCheck={false} autoCapitalize="off" className="field font-mono text-xs" />
        <Button type="submit" size="sm" variant="primary" disabled={busy || !input.trim()}>Load</Button>
        {shown.kind === "page" && (
          <>
            <Button variant="ghost" size="icon" aria-label="Reload preview" onClick={() => void open(shown.path)}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Open preview in new tab" onClick={() => window.open(shown.path, "_blank", "noopener,noreferrer")}>
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Button>
          </>
        )}
      </form>
      {error && <p role="alert" className="border-b border-hairline bg-bad-soft px-3 py-2 text-xs text-bad">{error}</p>}
      {shown.kind === "page" ? (
        <iframe key={shown.round} src={shown.path} title="Live preview" sandbox="allow-scripts allow-forms" className="min-h-0 w-full flex-1 border-0 bg-surface" />
      ) : (
        <div role="status" className="space-y-3 p-4 text-meta text-ink-2">
          {shown.kind === "silent" && (
            <>
              <p className="break-words">{shown.words}</p>
              <Button size="sm" disabled={busy} onClick={() => void open(shown.asked)}>Try again</Button>
            </>
          )}
          {shown.kind === "apart" && (
            <>
              <p className="break-words">{shown.asked} is running, but it cannot be shown inside Stolos.</p>
              <Button size="sm" onClick={() => window.open(shown.url, "_blank", "noopener,noreferrer")}>
                <ExternalLink className="size-3.5" aria-hidden="true" />
                Open it in a window
              </Button>
            </>
          )}
          {shown.kind === "nothing" && <p>Type a local address such as <code className="font-mono text-xs">localhost:3000</code>{hasOwn ? ", or show the project's own page." : "."}</p>}
          {hasOwn && own && (
            <Button size="sm" onClick={() => void open(own)}>
              <FileText className="size-3.5" aria-hidden="true" />
              Show index.html
            </Button>
          )}
        </div>
      )}
    </div>
  );
}