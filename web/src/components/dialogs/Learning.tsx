// Event-triggered learning switch, evolution counts, and manual run trigger.
import { useState } from "react";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { api, errText } from "@/lib/api";
import { compactNumber } from "@/lib/format";
import { plural } from "@/lib/tool-text";
import type { Learned } from "@/lib/types";

export function Learning({
  on,
  today,
  evolution,
  onSaved,
}: {
  on: boolean;
  today?: Learned["today"];
  evolution?: Learned["evolution"];
  onSaved: () => Promise<void>;
}) {
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [running, setRunning] = useState(false);

  const flip = async () => {
    try {
      await api("/api/settings", { practice: !on });
      setProblem("");
      await onSaved();
    } catch (e) {
      setProblem(errText(e));
    }
  };

  const runNow = async () => {
    setRunning(true);
    setProblem("");
    setNote("");
    try {
      const res = await api<{ message?: string; started?: boolean }>("/api/learned/trigger", {});
      setNote(res?.message || (res?.started ? "Learning pass started." : "Checked for new corrections."));
      await onSaved();
    } catch (e) {
      setProblem(errText(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" role="switch" className="switch mt-0.5" checked={on} onChange={() => void flip()} aria-describedby="learning-what" />
        <span className="min-w-0">
          Practise what I had to correct
          <span id="learning-what" className="mt-0.5 block text-meta text-ink-2">
            Triggered when you correct a run or a recurring issue shows up. Tests candidate rules on a copy using any connected model, and stops as soon as you send something.
          </span>
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3 pl-11.5">
        <Button size="sm" disabled={!on || running} onClick={() => void runNow()}>
          <Play className="size-3.5 text-icon" aria-hidden="true" />
          {running ? "Running" : "Run now"}
        </Button>
        {evolution && (
          <span className="text-meta text-ink-3 tabular-nums">
            {evolution.active} active, {evolution.promoted} promoted
          </span>
        )}
      </div>
      {today && today.sessions > 0 && (
        <p className="pl-11.5 text-meta text-ink-3 tabular-nums">
          Today: {plural(today.sessions, "request")}, {compactNumber(today.tokens)} tokens
        </p>
      )}
      {note && <p role="status" className="pl-11.5 text-meta text-good">{note}</p>}
      {problem && <p role="alert" className="pl-11.5 break-words text-bad">{problem}</p>}
    </div>
  );
}
