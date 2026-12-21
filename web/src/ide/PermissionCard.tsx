import { useEffect } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/kibo-ui/pill";
import { Confirmation, ConfirmationActions, ConfirmationTitle } from "@/components/ai-elements/confirmation";
import { DiffView } from "@/components/fleet/DiffView";
import { toolCommandOf, toolCwdOf, toolPathOf } from "@/lib/tools";
import { grantCardCopy } from "@/lib/grant-copy";
import { permissionModeLabel } from "@/lib/permission-mode";
import { maskHome } from "@/lib/format";
import type { PermissionOption } from "@/lib/types";
import type { PermissionReq } from "@/lib/reduce";

type Props = {
  req: PermissionReq;
  busy: boolean;
  home?: string;
  mode?: string;
  onDecide: (optionId: string | null, grantReversible?: boolean) => void;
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

function hasOpenDialog(): boolean {
  if (typeof document === "undefined") return false;
  if (document.querySelector('[aria-modal="true"], [data-vaul-drawer]')) return true;
  for (const el of Array.from(document.querySelectorAll("[role]"))) {
    const role = el.getAttribute("role");
    if ((role === "dialog" || role === "alertdialog") && el.getClientRects().length > 0) return true;
  }
  return false;
}

export function PermissionCard({ req, busy, home, mode, onDecide }: Props) {
  const tool = req.tool;
  const options = req.options;
  const allows = options.filter((o) => !isReject(o));
  const rejects = options.filter(isReject);
  const primary = allows.find((o) => o.kind === "allow_once") || allows[0] || null;
  const reversible = req.doorClass === "reversible" && Boolean(primary);
  const copy = grantCardCopy(req.grantCovers);
  const secondary = allows.filter((o) => o !== primary);
  const reject = rejects.find((o) => o.kind === "reject_once") || rejects[0] || null;
  const orderedRejects = reject ? [reject, ...rejects.filter((o) => o !== reject)] : [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (hasOpenDialog()) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || t.closest("input, textarea, select, [contenteditable]"))) return;
      const interactive = Boolean(t && t.closest("button, a, summary, [role]"));
      if (e.key === "Enter") {
        if (interactive || !primary) return;
        e.preventDefault();
        onDecide(primary.optionId, reversible ? true : undefined);
      } else if (e.key === "Escape" && reject) {
        // Escape rejects even when a button has focus; only editable fields and open sheets keep the key.
        e.preventDefault();
        onDecide(reject.optionId);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [primary, reject, reversible, onDecide]);

  const kind = tool?.kind || "other";
  const cmd = tool ? toolCommandOf(tool.rawInput) : "";
  const path = tool ? toolPathOf(tool.rawInput) : "";
  const cwd = tool ? toolCwdOf(tool.rawInput) : "";
  const isEdit = kind === "edit" || /write|edit|patch/i.test(tool?.name || "");
  const isShell = kind === "execute";

  return (
    <Confirmation
      approval={{ id: req.requestId }}
      state={"approval-requested" as never}
      data-testid="permission-card"
      data-request-id={req.requestId}
      className="flex flex-col gap-2 rounded-xl border border-hairline bg-surface p-3 sm:gap-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Pill variant="warning" className="min-h-6 py-0.5 text-xs">
          Needs you
        </Pill>
        <ConfirmationTitle className="text-sm text-ink-2">
          Approval for <span className="font-mono text-ink">{tool?.name || "an action"}</span>
        </ConfirmationTitle>
        <span data-testid="permission-mode" className="ml-auto text-xs font-medium text-ink-3">
          {permissionModeLabel(req.mode || mode)} mode
        </span>
        <span className="font-mono text-xs text-ink-3">{kind}</span>
      </div>

      <h2 className="text-ui font-medium text-ink">
        {isEdit ? "Allow this edit?" : isShell ? "Allow this command?" : "Allow " + (tool?.title || "this action") + "?"}
      </h2>

      {cmd ? (
        <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-hairline bg-[var(--code-bg)] px-3 py-2 font-mono text-sm leading-5 text-ink">
          {cmd}
        </pre>
      ) : null}
      {path ? <div className="break-all font-mono text-xs leading-5 text-ink-2">{path}</div> : null}
      {cwd ? (
        <div className="flex items-baseline gap-1.5 text-xs leading-5 text-ink-3">
          <span className="shrink-0">Runs in</span>
          <span className="min-w-0 truncate font-mono text-ink-2" title={maskHome(cwd, home)}>
            {maskHome(cwd, home)}
          </span>
        </div>
      ) : null}
      {tool?.diff ? <DiffView key={req.requestId} diff={tool.diff} maxLines={10} /> : null}
      {req.doorClass === "one-way" && req.doorReason ? (
        <p data-testid="one-way-reason" className="text-xs leading-5 text-ink">
          One-way: {req.doorReason}
        </p>
      ) : null}
      {req.doorClass === "reversible" && req.doorReason ? (
        <p data-testid="reversible-reason" className="text-xs leading-4 text-ink-2 sm:leading-5">
          Reversible: {req.doorReason}
        </p>
      ) : null}
      {reversible ? (
        <p data-testid="batch-reversible-coverage" className="text-xs leading-4 text-ink-2 sm:leading-5">
          {copy.coverage}
        </p>
      ) : null}
      {req.doorClass === "reversible" && req.reversibleFiles?.length ? (
        <div data-testid="batch-reversible-files" className="text-xs leading-4 text-ink-2 sm:leading-5">
          <span className="text-ink-3">Files in this turn: </span>
          <span className="break-all font-mono">{req.reversibleFiles.join(", ")}</span>
        </div>
      ) : null}

      <ConfirmationActions className="mt-1 flex flex-wrap items-center gap-2">
        <p className="mr-auto hidden text-xs leading-5 text-ink-3 sm:block">
          {reversible ? copy.enterHint : "Enter allows once. Escape rejects. Files stay untouched on reject."}
        </p>
        {options.length === 0 ? (
          <Button variant="outline" onClick={() => onDecide(null)} disabled={busy}>
            Dismiss
          </Button>
        ) : null}
        {reversible ? (
          <Button variant="default" onClick={() => onDecide(primary!.optionId, true)} disabled={busy}>
            <Check className="size-4" aria-hidden="true" />
            {copy.label}
          </Button>
        ) : primary ? (
          <Button variant="default" onClick={() => onDecide(primary.optionId)} disabled={busy}>
            <Check className="size-4" aria-hidden="true" />
            {labelFor(primary)}
          </Button>
        ) : null}
        {reversible ? (
          <Button variant="outline" onClick={() => onDecide(primary!.optionId)} disabled={busy} className="bg-surface text-ink">
            {labelFor(primary!)}
          </Button>
        ) : null}
        {secondary.map((o) => (
          <Button key={o.optionId} variant="outline" onClick={() => onDecide(o.optionId)} disabled={busy} className="bg-surface text-ink">
            {labelFor(o)}
          </Button>
        ))}
        {orderedRejects.map((o, i) => (
          <Button key={o.optionId} variant="destructive-outline" onClick={() => onDecide(o.optionId)} disabled={busy}>
            {i === 0 ? <X className="size-4" aria-hidden="true" /> : null}
            {labelFor(o)}
          </Button>
        ))}
      </ConfirmationActions>
    </Confirmation>
  );
}
