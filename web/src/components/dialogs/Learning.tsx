// The one switch for learning: whether Stolos may practise while nothing else runs.
import { useState } from "react";
import { api, errText } from "@/lib/api";
import { compactNumber } from "@/lib/format";
import { plural } from "@/lib/tool-text";
import type { Learned } from "@/lib/types";

export function Learning({ on, hasFree, today, onSaved }: { on: boolean; hasFree?: boolean; today?: Learned["today"]; onSaved: () => Promise<void> }) {
  const [problem, setProblem] = useState("");
  const flip = async () => {
    try {
      await api("/api/settings", { practice: !on });
      setProblem("");
      await onSaved();
    } catch (e) {
      setProblem(errText(e));
    }
  };
  return (
    <div className="space-y-2">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" role="switch" className="switch mt-0.5" checked={on} onChange={() => void flip()} aria-describedby="learning-what" />
        <span className="min-w-0">
          Practise what I had to correct
          <span id="learning-what" className="mt-0.5 block text-meta text-ink-2">While nothing else runs, Stolos repeats a request you corrected on a copy, until it knows the rule that makes it right the first time. It stops when you send something.</span>
        </span>
      </label>
      {on && hasFree === false && <p className="pl-11.5 text-meta text-ink-2">Idle learning needs a connected free OpenRouter or NVIDIA NIM key above.</p>}
      {today && today.sessions > 0 && <p className="pl-11.5 text-meta text-ink-3 tabular-nums">Today: {plural(today.sessions, "request")}, {compactNumber(today.tokens)} tokens</p>}
      {problem && <p role="alert" className="break-words text-bad">{problem}</p>}
    </div>
  );
}
