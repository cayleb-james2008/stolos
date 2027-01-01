// One helper's task, its report and its own steps, fetched only when he opens it.
import { useEffect, useState } from "react";
import { MessageSquare, Square } from "lucide-react";
import { Button, oneClick } from "@/components/ui/Button";
import { useUi } from "@/app/ui";
import { api, sessionUrl } from "@/lib/api";
import { Markdown } from "@/lib/markdown";
import { crewName } from "@/lib/people";
import type { Helper, HelperStep } from "@/lib/types";

export function HelperDetail({ sessionId, helper }: { sessionId: string; helper: Helper }) {
  const { actions, write } = useUi();
  const [steps, setSteps] = useState<HelperStep[] | null>(null);
  const [stopping, setStopping] = useState(false);
  const stop = async () => {
    setStopping(true);
    if (!(await actions.stopHelper(helper.id))) setStopping(false);
  };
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
      {helper.task && !helper.said?.some((x) => x.text === helper.task) && <p className="text-meta break-words text-ink-2">{helper.task}</p>}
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
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => write("to " + helper.name + ": ")} className="min-w-0">
          <MessageSquare className="size-4 shrink-0 text-icon" aria-hidden="true" />
          <span className="truncate">Message {crewName(helper.name)}</span>
        </Button>
        {helper.stops && helper.state === "working" && (
          <Button disabled={stopping} {...oneClick} onClick={() => void stop()}>
            <Square className="size-3 fill-current text-icon" aria-hidden="true" />
            {stopping ? "Stopping" : "Stop"}
          </Button>
        )}
      </div>
    </div>
  );
}