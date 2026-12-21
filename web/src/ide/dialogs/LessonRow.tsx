import { Check, ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

export type LessonEvidence = {
  session_id: string;
  turn_id: string;
  receipt?: string;
  proof?: string;
  file?: string;
};

export type LessonPromotion = { kind: "check" | "policy"; target: string; why: string };

export type Lesson = {
  id: string;
  summary: string;
  body?: string;
  evidence: LessonEvidence[];
  kind: "mechanical" | "judgement" | "navigation";
  scope: string;
  status: "proposed" | "accepted" | "rejected";
  seen_in: string[];
  promotion?: LessonPromotion;
  reject_reason?: string;
  created_at: number;
  updated_at: number;
};

function short(text: string, max = 120): string {
  const s = text.replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export function LessonRow({
  lesson,
  expanded,
  fullBody,
  busy,
  rejectOpen,
  rejectReason,
  onToggleBody,
  onAccept,
  onRejectOpen,
  onRejectReason,
  onRejectConfirm,
  onOpenSession,
}: {
  lesson: Lesson;
  expanded: boolean;
  fullBody?: string;
  busy: boolean;
  rejectOpen: boolean;
  rejectReason: string;
  onToggleBody: () => void;
  onAccept: () => void;
  onRejectOpen: () => void;
  onRejectReason: (value: string) => void;
  onRejectConfirm: () => void;
  onOpenSession: (sessionId: string) => void;
}) {
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge size="sm" variant="secondary">{lesson.kind}</Badge>
        <span className="text-xs text-ink-3">{lesson.scope}</span>
        <span className="font-mono text-xs tabular-nums text-ink-3">
          seen in {lesson.seen_in.length} {lesson.seen_in.length === 1 ? "session" : "sessions"}
        </span>
        <span className="font-mono text-xs text-ink-3">{lesson.id}</span>
      </div>
      <p className="mt-1.5 text-sm font-medium leading-5 text-ink">{lesson.summary}</p>
      {lesson.promotion ? (
        <div className="mt-1.5 space-y-0.5 text-xs leading-5 text-ink-2">
          <p>
            <span className="text-ink-3">Proposed {lesson.promotion.kind}:</span> {lesson.promotion.target}
          </p>
          <p className="text-ink-3">{lesson.promotion.why}</p>
        </div>
      ) : null}
      <div className="mt-2 space-y-1">
        {lesson.evidence.map((ev, i) => (
          <div key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 text-ink-2">
            <code className="font-mono text-ink-2">{ev.session_id} / {ev.turn_id}</code>
            {ev.proof ? <span className="min-w-0 truncate text-ink-2" title={ev.proof}>{short(ev.proof, 80)}</span> : null}
            {ev.file ? <code className="font-mono text-ink-3">{ev.file}</code> : null}
            {ev.receipt ? (
              <span className="min-w-0 truncate font-mono text-ink-3" title={ev.receipt}>
                receipt: {short(ev.receipt, 60)}
              </span>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              aria-label={"Open run " + ev.session_id}
              onClick={() => onOpenSession(ev.session_id)}
            >
              <ExternalLink className="size-3" aria-hidden="true" />
              Open run
            </Button>
          </div>
        ))}
      </div>
      {expanded ? (
        <p className="mt-2 whitespace-pre-wrap rounded-md bg-track/40 px-2 py-1.5 text-xs leading-5 text-ink-2">
          {fullBody ?? "Loading full lesson…"}
        </p>
      ) : null}
      {lesson.status === "rejected" && lesson.reject_reason ? (
        <p className="mt-1.5 text-xs leading-5 text-ink-3">Rejected: {lesson.reject_reason}</p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" className="bg-track/50 text-ink" onClick={onToggleBody}>
          {expanded ? "Hide lesson" : "Show full lesson"}
        </Button>
        {lesson.status === "proposed" ? (
          <>
            <Button variant="default" size="sm" onClick={onAccept} disabled={busy}>
              <Check className="size-3.5" aria-hidden="true" />
              Accept
            </Button>
            <Button variant="outline" size="sm" className="bg-track/50 text-ink" onClick={onRejectOpen} disabled={busy}>
              <X className="size-3.5" aria-hidden="true" />
              Reject
            </Button>
          </>
        ) : null}
      </div>
      {rejectOpen ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            value={rejectReason}
            onChange={(e) => onRejectReason(e.target.value)}
            aria-label="Reject reason"
            placeholder="Short reason"
            className="h-8 min-w-[180px] flex-1 text-sm"
          />
          <Button variant="default" size="sm" onClick={onRejectConfirm} disabled={busy || !rejectReason.trim()}>
            Confirm reject
          </Button>
        </div>
      ) : null}
    </li>
  );
}
