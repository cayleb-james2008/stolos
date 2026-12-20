import { useEffect, useState } from "react";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { SHELL } from "./shared";

export function RetroDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (note: string) => Promise<{ ok: boolean; output: string }>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setNote("");
      setBusy(false);
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    const text = note.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      const res = await onSubmit(text);
      if (res.ok) onOpenChange(false);
      else setError(res.output || "The vault did not accept the lesson.");
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={SHELL}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-title font-medium">Record a lesson</DialogTitle>
          <DialogDescription className="text-sm leading-5 text-ink-2">
            One line for the next run, written as when this happens, do that. It lands in Fleet’s ranked lesson list so every future session reads it.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder="When a plan needs a new library, check its license before installing."
          aria-label="Lesson"
          className="min-h-[84px] resize-none border-hairline bg-track/40 text-sm"
        />
        {error ? <p className="text-sm leading-5 text-destructive-foreground">{error}</p> : null}
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy} className="bg-track/50 text-ink">
            Cancel
          </Button>
          <Button variant="default" onClick={() => void submit()} disabled={busy || !note.trim()} >
            <Undo2 className="size-4" aria-hidden="true" />
            Record lesson
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
