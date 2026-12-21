import { useEffect, useState } from "react";
import { Inbox } from "lucide-react";
import { toast } from "sonner";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { SHELL } from "./shared";
import { LessonRow, type Lesson } from "./LessonRow";

const STATUSES = [
  { value: "proposed", label: "Proposed" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
] as const;

type InboxStatus = (typeof STATUSES)[number]["value"];

export function RetroDialog({
  open,
  onOpenChange,
  onOpenSession,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenSession?: (sessionId: string) => void;
}) {
  const [status, setStatus] = useState<InboxStatus>("proposed");
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [bodies, setBodies] = useState<Record<string, string>>({});
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const load = async (nextStatus: InboxStatus) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ lessons: Lesson[] }>("/api/lessons?status=" + encodeURIComponent(nextStatus));
      setLessons(res.lessons);
    } catch (e) {
      setLessons([]);
      setError(String((e as Error).message || e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setExpandedId(null);
    setRejectId(null);
    setRejectReason("");
    void load(status);
  }, [open, status]);

  const accept = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await api("/api/lessons/" + encodeURIComponent(id) + "/accept", { body: {} });
      toast("Lesson accepted and added to lessons.index.md");
      await load(status);
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (id: string) => {
    const reason = rejectReason.trim();
    if (!reason) {
      setError("Write a short reason to reject this lesson.");
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      await api("/api/lessons/" + encodeURIComponent(id) + "/reject", { body: { reason } });
      toast("Lesson rejected");
      setRejectId(null);
      setRejectReason("");
      await load(status);
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusyId(null);
    }
  };

  const toggleBody = async (lesson: Lesson) => {
    if (expandedId === lesson.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(lesson.id);
    if (lesson.body || bodies[lesson.id]) return;
    try {
      const res = await api<{ lesson: Lesson }>("/api/lessons/" + encodeURIComponent(lesson.id));
      setBodies((cur) => ({ ...cur, [lesson.id]: res.lesson.body || "" }));
    } catch (e) {
      setError(String((e as Error).message || e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={SHELL + " max-h-[86vh] max-w-[680px] overflow-y-auto"}>
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2 text-title font-medium">
            <Inbox className="size-4" aria-hidden="true" />
            Lesson inbox
          </DialogTitle>
          <DialogDescription className="text-sm leading-5 text-ink-2">
            Lessons captured automatically when a run ends stay proposed until you accept or reject them. Accepted lessons go into lessons.index.md (max 50 lines, about 2,000 tokens).
          </DialogDescription>
        </DialogHeader>

        <SegmentedControl aria-label="Lesson status" className="w-fit">
          {STATUSES.map((s) => (
            <SegmentedControlItem
              key={s.value}
              size="sm"
              aria-pressed={status === s.value}
              data-checked={status === s.value ? "" : undefined}
              onClick={() => setStatus(s.value)}
            >
              {s.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>

        {error ? (
          <p role="alert" className="text-sm leading-5 text-destructive-foreground">
            {error}
          </p>
        ) : null}
        {loading ? (
          <p className="py-3 text-sm text-ink-2">Loading lessons…</p>
        ) : lessons.length === 0 ? (
          <p className="py-3 text-sm text-ink-2">
            No {status} lessons {status === "proposed" ? "waiting" : "yet"}.
          </p>
        ) : (
          <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-surface">
            {lessons.map((lesson) => (
              <LessonRow
                key={lesson.id}
                lesson={lesson}
                expanded={expandedId === lesson.id}
                fullBody={bodies[lesson.id]}
                busy={busyId === lesson.id}
                rejectOpen={rejectId === lesson.id}
                rejectReason={rejectId === lesson.id ? rejectReason : ""}
                onToggleBody={() => void toggleBody(lesson)}
                onAccept={() => void accept(lesson.id)}
                onRejectOpen={() => {
                  setRejectId(lesson.id);
                  setRejectReason("");
                }}
                onRejectReason={setRejectReason}
                onRejectConfirm={() => void reject(lesson.id)}
                onOpenSession={(sessionId) => {
                  onOpenChange(false);
                  onOpenSession?.(sessionId);
                }}
              />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
