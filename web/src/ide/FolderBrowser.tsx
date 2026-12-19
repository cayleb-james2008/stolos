import { useCallback, useEffect, useState } from "react";
import { ArrowUp, Folder, FolderOpen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { maskHome } from "@/lib/format";

type FsList = { path: string; home: string; parent: string | null; dirs: Array<{ name: string; path: string }> };

type Props = {
  onPick: (path: string) => Promise<void> | void;
  pickLabel: string;
};

export function FolderBrowser({ onPick, pickLabel }: Props) {
  const [data, setData] = useState<FsList | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");

  const load = useCallback(async (target: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<FsList>("/api/fs/list?path=" + encodeURIComponent(target));
      setData(res);
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load("~");
  }, [load]);

  const pickTyped = async () => {
    const target = typed.trim();
    if (!target) return;
    if (!target.startsWith("/") && !target.startsWith("~")) {
      setError("Type an absolute path starting with / or ~");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onPick(target);
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  const pick = async () => {
    if (!data) return;
    setBusy(true);
    setError(null);
    try {
      await onPick(data.path);
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 px-1">
        <FolderOpen className="size-4 shrink-0 text-icon" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-mono text-xs leading-5 text-ink-2" title={data?.path || ""}>
          {data ? maskHome(data.path, data.home) : "Reading your folders"}
        </span>
        {data?.parent ? (
          <Button variant="ghost" size="xs" onClick={() => void load(data.parent!)} disabled={loading} className="text-ink-2">
            <ArrowUp className="size-3.5" aria-hidden="true" />
            Up
          </Button>
        ) : null}
      </div>

      <ul className="h-[236px] space-y-0.5 overflow-y-auto rounded-lg border border-hairline bg-track/60 p-1.5">
        {error && !data ? (
          <li className="px-2 py-2 text-sm leading-5 text-destructive-foreground">{error}</li>
        ) : loading && !data ? (
          <li className="flex items-center gap-2 px-2 py-2 text-sm text-ink-2">
            <Loader2 className="size-4 animate-spin text-icon motion-reduce:animate-none" aria-hidden="true" />
            Reading folders
          </li>
        ) : data && data.dirs.length === 0 ? (
          <li className="px-2 py-2 text-sm leading-5 text-ink-2">No sub-folders here. You can open this folder.</li>
        ) : (
          (data?.dirs || []).map((d) => (
            <li key={d.path}>
              <Button
                variant="ghost"
                onClick={() => void load(d.path)}
                disabled={loading}
                className="h-8 w-full justify-start gap-2 rounded-md px-2 text-sm font-normal text-ink-2"
              >
                <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />
                <span className="truncate">{d.name}</span>
              </Button>
            </li>
          ))
        )}
      </ul>

      {error && data ? <p className="px-1 text-xs leading-5 text-destructive-foreground">{error}</p> : null}

      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void pickTyped();
        }}
      >
        <Input
          aria-label="Folder path"
          placeholder="~/Projects/my-app or /mnt/data/project"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className="font-mono text-xs"
        />
        <Button type="submit" variant="outline" size="sm" disabled={busy || !typed.trim()}>
          Open path
        </Button>
      </form>

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs leading-5 text-ink-3">Fleet only reads the folder you pick.</span>
        <Button variant="default" onClick={() => void pick()} disabled={!data || loading || busy} className="gap-1.5 text-sm">
          {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FolderOpen className="size-4" aria-hidden="true" />}
          {pickLabel}
        </Button>
      </div>
    </div>
  );
}
