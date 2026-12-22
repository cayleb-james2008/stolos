// Pick a project folder under his home, or type a path.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowUp, Folder } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogHead } from "@/components/ui/Dialog";
import { api, errText } from "@/lib/api";
import { maskHome } from "@/lib/format";

type Listing = { path: string; home: string; parent: string | null; dirs: Array<{ name: string; path: string }> };

function Browser({ onPick }: { onPick: (path: string) => Promise<void> }) {
  const [data, setData] = useState<Listing | null>(null);
  const [problem, setProblem] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (path: string) => {
    try {
      setData(await api<Listing>("/api/fs/list?path=" + encodeURIComponent(path)));
      setProblem("");
    } catch (e) {
      setProblem(errText(e));
    }
  }, []);
  useEffect(() => {
    void load("~");
  }, [load]);

  const pick = async (path: string) => {
    setBusy(true);
    setProblem("");
    try {
      await onPick(path);
    } catch (e) {
      setProblem(errText(e));
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (typed.trim()) void pick(typed.trim());
  };

  return (
    <div className="flex min-h-0 flex-col gap-3 px-5 pb-5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink-2">{data ? maskHome(data.path, data.home) : "Reading your folders"}</span>
        {data?.parent && (
          <Button onClick={() => void load(data.parent!)}>
            <ArrowUp className="size-3.5" aria-hidden="true" />
            Up
          </Button>
        )}
      </div>
      <ul className="h-72 min-h-24 overflow-y-auto rounded-card border border-hairline bg-board p-1.5">
        {data?.dirs.map((d) => (
          <li key={d.path}>
            <button type="button" onClick={() => void load(d.path)} className="row min-h-8 px-2.5">
              <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />
              <span className="truncate">{d.name}</span>
            </button>
          </li>
        ))}
        {data && !data.dirs.length && <li className="px-2.5 py-1.5 text-ink-2">No folders inside. You can open this one.</li>}
      </ul>
      {problem && <p role="alert" className="break-words text-bad">{problem}</p>}
      <form onSubmit={submit} className="flex gap-2">
        <input className="field font-mono" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Folder path" placeholder="~/Work/my-app" />
        <Button size="md" type="submit" disabled={!typed.trim() || busy}>Open path</Button>
      </form>
      <Button size="md" variant="primary" className="self-end" disabled={!data || busy} onClick={() => void pick(data!.path)}>{busy ? "Looking through it" : "Open this folder"}</Button>
    </div>
  );
}

export function FolderDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (path: string) => Promise<void> }) {
  return (
    <Dialog open={open} onClose={onClose} label="Add a project">
      <DialogHead title="Add a project" onClose={onClose} />
      <Browser onPick={onPick} />
    </Dialog>
  );
}
