import {
  LESSON_INDEX_MAX_LINES,
  LESSON_STATUSES,
  MAX_REJECT_REASON,
  evidenceKey,
  lessonError,
  type LessonCandidate,
  type LessonRecord,
  type LessonStatus,
  type LessonSummary,
} from "./lessons-model.ts";
import {
  lessonVaultDir,
  optionalLessonVaultDir,
  readLessonFile,
  summarize,
  writeLessonFile,
  type LessonStore,
} from "./lessons-io.ts";
import { oneLine, uid } from "./util.ts";

export {
  INDEX_FILE,
  LESSON_INDEX_MAX_CHARS,
  LESSON_INDEX_MAX_LINE_CHARS,
  LESSON_INDEX_MAX_LINES,
  LESSON_INDEX_TOKEN_BUDGET,
  LESSON_KINDS,
  LESSON_STATUSES,
  MAX_REJECT_REASON,
  type LessonCandidate,
  type LessonEvidence,
  type LessonFile,
  type LessonKind,
  type LessonPromotion,
  type LessonRecord,
  type LessonStatus,
  type LessonSummary,
} from "./lessons-model.ts";
export {
  lessonVaultDir,
  readLessonFile,
  renderLessonIndex,
  writeLessonFile,
  type LessonStore,
} from "./lessons-io.ts";

export function promote(record: Pick<LessonRecord, "kind" | "scope" | "summary" | "seen_in">): LessonRecord["promotion"] {
  const sessions = record.seen_in.join(", ");
  const why = "Seen in " + record.seen_in.length + " separate sessions (" + sessions + ").";
  if (record.kind === "mechanical") {
    return { kind: "check", target: "Add a regression check that enforces: " + record.summary, why: why + " A check prevents this repeat." };
  }
  return { kind: "policy", target: "Add a policy rule for " + record.scope + ": " + record.summary, why: why + " A rule reminds the agent before the same choice." };
}

export function recordCandidates(store: LessonStore, sessionId: string, candidates: LessonCandidate[]): LessonRecord[] {
  if (!candidates.length) return [];
  const vault = lessonVaultDir(store);
  const data = readLessonFile(vault);
  const now = Date.now();
  const saved: LessonRecord[] = [];
  for (const c of candidates) {
    const key = c.key || c.kind + ":" + c.scope + ":" + c.summary.toLowerCase();
    const existing = data.lessons.find((l) => (l.key || l.kind + ":" + l.scope + ":" + l.summary.toLowerCase()) === key);
    if (existing) {
      const seen = new Set(existing.seen_in);
      for (const ev of c.evidence) seen.add(ev.session_id);
      seen.add(sessionId);
      const previousEvidence = new Set(existing.evidence.map(evidenceKey));
      for (const ev of c.evidence) {
        if (!previousEvidence.has(evidenceKey(ev))) {
          existing.evidence.push({ ...ev });
          previousEvidence.add(evidenceKey(ev));
        }
      }
      existing.seen_in = [...seen];
      if (existing.seen_in.length >= 2) {
        const nextPromotion = promote(existing);
        if (!existing.promotion) {
          existing.promotion = nextPromotion;
          // A new check/policy proposal must appear in the default Proposed inbox, even if the
          // lesson was accepted before. Nothing installs or stays accepted without review.
          existing.status = "proposed";
          delete existing.reject_reason;
        } else {
          existing.promotion = nextPromotion;
        }
      }
      existing.updated_at = now;
      saved.push(existing);
      continue;
    }
    const seen = new Set<string>([sessionId]);
    for (const ev of c.evidence) seen.add(ev.session_id);
    const base = { kind: c.kind, scope: c.scope, summary: c.summary, seen_in: [...seen] };
    const rec: LessonRecord = {
      id: uid("lsn"),
      summary: oneLine(c.summary, 200),
      body: c.body.slice(0, 8000),
      evidence: c.evidence.map((ev) => ({ ...ev })),
      kind: c.kind,
      scope: oneLine(c.scope, 80),
      status: "proposed",
      seen_in: [...seen],
      key,
      ...(seen.size >= 2 ? { promotion: promote(base) } : {}),
      created_at: now,
      updated_at: now,
    };
    data.lessons.push(rec);
    saved.push(rec);
  }
  writeLessonFile(vault, data);
  return saved;
}

export function listLessons(store: LessonStore, opts: { status?: string; env?: NodeJS.ProcessEnv; home?: string } = {}): LessonSummary[] {
  const status = opts.status || "proposed";
  if (status !== "all" && !LESSON_STATUSES.includes(status as LessonStatus)) throw lessonError("Bad lesson status: " + status);
  const vault = optionalLessonVaultDir(store, opts);
  if (!vault) return [];
  const data = readLessonFile(vault);
  return data.lessons
    .filter((l) => status === "all" || l.status === status)
    .sort((a, b) => b.updated_at - a.updated_at || b.created_at - a.created_at || b.id.localeCompare(a.id))
    .map(summarize);
}

export function getLesson(store: LessonStore, id: string, opts: { env?: NodeJS.ProcessEnv; home?: string } = {}): LessonRecord {
  const vault = lessonVaultDir(store, opts);
  const found = readLessonFile(vault).lessons.find((l) => l.id === id);
  if (!found) throw lessonError("Unknown lesson", 404);
  return found;
}

export function acceptLesson(store: LessonStore, id: string): LessonRecord {
  const vault = lessonVaultDir(store);
  const data = readLessonFile(vault);
  const rec = data.lessons.find((l) => l.id === id);
  if (!rec) throw lessonError("Unknown lesson", 404);
  if (rec.status !== "accepted") {
    const accepted = data.lessons.filter((l) => l.status === "accepted").length;
    if (accepted >= LESSON_INDEX_MAX_LINES) {
      throw lessonError("lessons.index.md is at its " + LESSON_INDEX_MAX_LINES + "-line cap; reject a lesson before accepting another", 409);
    }
    rec.status = "accepted";
    delete rec.reject_reason;
    rec.updated_at = Date.now();
    writeLessonFile(vault, data);
  }
  return rec;
}

export function rejectLesson(store: LessonStore, id: string, reason: string): LessonRecord {
  const clean = oneLine(reason || "", MAX_REJECT_REASON + 1).trim();
  if (!clean) throw lessonError("A short reason is required to reject a lesson");
  if (clean.length > MAX_REJECT_REASON) throw lessonError("Reject reason is too long (max " + MAX_REJECT_REASON + " characters)");
  const vault = lessonVaultDir(store);
  const data = readLessonFile(vault);
  const rec = data.lessons.find((l) => l.id === id);
  if (!rec) throw lessonError("Unknown lesson", 404);
  rec.status = "rejected";
  rec.reject_reason = clean;
  rec.updated_at = Date.now();
  writeLessonFile(vault, data);
  return rec;
}
