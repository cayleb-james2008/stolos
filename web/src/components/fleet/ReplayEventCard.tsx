import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DoneContract, FleetEvent, ToolState } from "@/lib/types";
import { toolOutputText, toolSubtitle } from "@/lib/tools";
import { DiffView } from "./DiffView";

function resultText(label: string, r: { state: string; exitCode: number | null; at: number | null } | undefined): string {
  if (!r) return label + ": missing";
  const bits = [r.state];
  if (r.exitCode !== null) bits.push("exit " + r.exitCode);
  if (r.at !== null) bits.push(new Date(r.at).toLocaleTimeString());
  return label + ": " + bits.join(" · ");
}

function EventBody({ event }: { event: FleetEvent }) {
  const d = event.data || {};
  if (event.type === "tool.call" || event.type === "tool.update") {
    const tool = d.tool as ToolState | undefined;
    if (!tool) return null;
    const output = toolOutputText(tool);
    const subtitle = toolSubtitle(tool);
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-sm font-medium text-ink">{tool.title || tool.name || "Tool"}</span>
          <span className="font-mono text-xs text-ink-3">{tool.status || ""}</span>
        </div>
        {subtitle ? <p className="break-all font-mono text-xs leading-5 text-ink-2">{subtitle}</p> : null}
        {tool.diff ? <DiffView diff={tool.diff} maxLines={30} /> : null}
        {output ? (
          <pre
            data-testid="replay-event-output"
            className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-md border border-hairline bg-[var(--code-bg)] p-3 font-mono text-xs leading-5 text-ink-2"
          >
            {output}
          </pre>
        ) : null}
      </div>
    );
  }
  if (event.type === "permission.request") {
    const opts = Array.isArray(d.options) ? (d.options as Array<{ name?: string; optionId?: string }>) : [];
    const tool = d.tool as ToolState | undefined;
    return (
      <div className="space-y-1 text-sm leading-5 text-ink-2">
        <p>Approval requested for {tool?.title || tool?.name || d.toolCallId || "a tool"}.</p>
        {opts.length ? <p className="text-xs text-ink-3">Options: {opts.map((o) => o.name || o.optionId || "option").join(", ")}</p> : null}
      </div>
    );
  }
  if (event.type === "permission.resolved") {
    const decision = d.cancelled ? "Cancelled" : d.optionId ? String(d.optionId) : "No option";
    return (
      <div className="space-y-1 text-sm leading-5 text-ink-2">
        <p>Approval decision: <span className="font-mono text-xs text-ink">{decision}</span></p>
        {typeof d.doorClass === "string" && d.doorClass ? (
          <p className="text-xs text-ink-3">
            Door: {String(d.doorClass)}{typeof d.doorReason === "string" && d.doorReason ? " · " + d.doorReason : ""}
          </p>
        ) : null}
        {d.source ? (
          <p className="text-xs text-ink-3">
            Policy: {String(d.source)}{typeof d.policyHash === "string" && d.policyHash ? " · " + d.policyHash.slice(0, 8) : ""}
          </p>
        ) : null}
      </div>
    );
  }
  if (event.type === "done_contract") {
    const contract = d.done_contract as DoneContract | undefined;
    if (!contract) return null;
    return (
      <div className="space-y-2">
        <p className="break-words text-sm leading-5 text-ink-2">“{contract.request}”</p>
        {contract.invalid ? <p className="text-xs leading-5 text-ink-3">Invalid contract: {contract.invalid}</p> : null}
        <ul className="space-y-1.5">
          {contract.criteria.map((c, i) => (
            <li key={i} className="rounded-md border border-hairline bg-track px-2.5 py-2 text-xs leading-5 text-ink-2">
              <div className="font-medium text-ink">{c.criterion}</div>
              <div>{resultText("Baseline", c.baseline)}</div>
              <div>{resultText("Evidence", c.result)}</div>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return <p className="text-xs leading-5 text-ink-3">Event type: {event.type}</p>;
}

/** Exact replay event opened from a proof link; read-only and shown inside the existing transcript. */
export function ReplayEventCard({ event, onClose }: { event: FleetEvent; onClose?: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
  }, [event.seq, event.type]);
  return (
    <section
      ref={ref}
      data-testid="replay-event"
      data-event-seq={event.seq}
      data-event-type={event.type}
      aria-label={"Replay event " + event.seq + " " + event.type}
      className="rounded-xl border border-hairline bg-surface p-4 shadow-none"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-ink">Replay event #{event.seq}</h3>
          <p className="mt-0.5 font-mono text-xs leading-5 text-ink-3">{event.type}</p>
        </div>
        {onClose ? (
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            aria-label="Close replay event"
            className="size-8 shrink-0 text-icon hover:bg-track hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <div className="mt-3"><EventBody event={event} /></div>
    </section>
  );
}
