// One helper's task, its report and its own steps, fetched only when he opens it.
import { useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useUi } from "@/app/ui";
import { api, sessionUrl } from "@/lib/api";
import { Markdown } from "@/lib/markdown";
import { crewName } from "@/lib/people";
import type { Helper, HelperStep } from "@/lib/types";

export function HelperDetail({ sessionId, helper }: { sessionId: string; helper: Helper }) {
  const { write } = useUi();
  const [steps, setSteps] = useState<HelperStep[] | null>(null);
  useEffect(() => {
    let gone = false;
    api<{ steps: HelperStep[] }>(sessionUrl(sessionId, "helpers/" + encodeURIComponent(helper.name)))
      .then((r) => !gone && setSteps(r.steps))
      .catch(() => !gone && setSteps([]));
    return () => {
      gone = true;
    };
    // The helper's own events say when there is more to read.
  }, [sessionId, helper.name, helper.state, helper.steps]);

  return (
    <div className="space-y-4 px-2.5 pt-1 pb-4 pl-12.5">
      {/* A task that is only what he said to it stands once, as his words. */}
      {!helper.said?.some((x) => x.text === helper.task) && <p className="text-meta break-words text-ink-2">{helper.task}</p>}
      {helper.said?.map((x, i) => <p key={i} className="text-meta break-words">You: {x.text}</p>)}
      {helper.report && <div className="small-md"><Markdown text={helper.report} /></div>}
      {steps === null ? (
        <p className="text-meta text-ink-3">Reading the steps</p>
      ) : steps.length > 0 ? (
        <ul className="max-h-64 space-y-1 overflow-y-auto text-meta text-ink-2" tabIndex={0} aria-label={"Steps of " + crewName(helper.name)}>
          {steps.map((s, i) => <li key={i} className="truncate">{s.text}</li>)}
        </ul>
      ) : (
        <p className="text-meta text-ink-3">No steps to show.</p>
      )}
      <Button onClick={() => write("to " + helper.name + ": ")}>
        <MessageSquare className="size-4 text-icon" aria-hidden="true" />
        Message {crewName(helper.name)}
      </Button>
    </div>
  );
}