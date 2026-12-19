import { useEffect } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/kibo-ui/pill";
import { toolCommandOf, toolPathOf } from "@/lib/tools";
import type { PermissionOption } from "@/lib/types";
import type { PermissionReq } from "@/lib/reduce";
import { DiffView } from "./Transcript";

type Props = {
  req: PermissionReq;
  busy: boolean;
  onDecide: (optionId: string | null) => void;
};

function labelFor(o: PermissionOption): string {
  switch (o.kind) {
    case "allow_once":
      return "Allow once";
    case "allow_always":
      return "Allow for this session";
    case "reject_once":
      return "Reject";
    case "reject_always":
      return "Always reject";
    default:
      return o.name || "Choose";
  }
}

function isReject(o: PermissionOption): boolean {
  return String(o.kind).startsWith("reject") || /reject|deny|cancel/i.test(o.optionId + " " + o.name);
}

export function PermissionCard({ req, busy, onDecide }: Props) {
  const tool = req.tool;
  const options = req.options;
  const allows = options.filter((o) => !isReject(o));
  const rejects = options.filter(isReject);
  const primary = allows.find((o) => o.kind === "allow_once") || allows[0] || null;
  const secondary = allows.filter((o) => o !== primary);
  const reject = rejects[0] || null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (document.querySelector('[data-state="open"], [data-vaul-drawer]')) return;
      const t = e.target as HTMLElement | null;
      const typing = Boolean(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable));
      if (typing) return;
      if (e.key === "Enter" && primary) {
        e.preventDefault();
        onDecide(primary.optionId);
      } else if (e.key === "Escape" && reject) {
        e.preventDefault();
        onDecide(reject.optionId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [primary, reject, onDecide]);

  const kind = tool?.kind || "other";
  const cmd = tool ? toolCommandOf(tool.rawInput) : "";
  const path = tool ? toolPathOf(tool.rawInput) : "";
  const isEdit = kind === "edit" || /write|edit|patch/i.test(tool?.name || "");
  const isShell = kind === "execute";

  return (
    <div className="mx-auto w-full max-w-[860px] px-4 pb-2 sm:px-8">
      <div className="rounded-2xl border border-warning-foreground bg-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Pill variant="warning" className="min-h-6 py-0.5 text-xs">
            Needs you
          </Pill>
          <span className="text-sm text-ink-2">
            Approval for <span className="font-mono text-ink">{tool?.name || "an action"}</span>
          </span>
          <span className="ml-auto font-mono text-xs text-ink-3">{kind}</span>
        </div>

        <h2 className="mt-2.5 text-ui font-medium text-ink">
          {isEdit ? "Allow this edit?" : isShell ? "Allow this command?" : "Allow " + (tool?.title || "this action") + "?"}
        </h2>

        {cmd ? (
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-hairline bg-board px-3 py-2 font-mono text-sm leading-5 text-ink">
            {cmd}
          </pre>
        ) : null}
        {path ? <div className="mt-1.5 break-all font-mono text-xs leading-5 text-ink-2">{path}</div> : null}
        {tool?.diff ? (
          <div className="mt-2">
            <DiffView diff={tool.diff} />
          </div>
        ) : null}

        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          {options.length === 0 ? (
            <Button variant="outline" onClick={() => onDecide(null)} disabled={busy}>
              Dismiss
            </Button>
          ) : null}
          {primary ? (
            <Button variant="default" onClick={() => onDecide(primary.optionId)} disabled={busy}>
              <Check className="size-4" aria-hidden="true" />
              {labelFor(primary)}
            </Button>
          ) : null}
          {secondary.map((o) => (
            <Button key={o.optionId} variant="outline" onClick={() => onDecide(o.optionId)} disabled={busy} className="bg-surface">
              {labelFor(o)}
            </Button>
          ))}
          {reject ? (
            <Button variant="destructive-outline" onClick={() => onDecide(reject.optionId)} disabled={busy} className="ml-auto">
              <X className="size-4" aria-hidden="true" />
              {labelFor(reject)}
            </Button>
          ) : null}
        </div>
        <p className="mt-2.5 text-xs leading-5 text-ink-3">Enter allows once. Escape rejects. A rejection stops this step and leaves the files untouched.</p>
      </div>
    </div>
  );
}
