export const LESSON_INDEX_MAX_LINES = 50;
export const LESSON_INDEX_MAX_LINE_CHARS = 160;
export const LESSON_INDEX_MAX_CHARS = LESSON_INDEX_MAX_LINES * LESSON_INDEX_MAX_LINE_CHARS;
export const LESSON_INDEX_TOKEN_BUDGET = 2000;
export const LESSON_KINDS = ["mechanical", "judgement", "navigation"] as const;
export const LESSON_STATUSES = ["proposed", "accepted", "rejected"] as const;
export const MAX_REJECT_REASON = 240;
export const LESSONS_FILE = "lessons.json";
export const INDEX_FILE = "lessons.index.md";
export const MAX_EVIDENCE_TEXT = 2000;

export type LessonKind = (typeof LESSON_KINDS)[number];
export type LessonStatus = (typeof LESSON_STATUSES)[number];

export type LessonEvidence = {
  session_id: string;
  turn_id: string;
  receipt?: string;
  proof?: string;
  file?: string;
};

export type LessonPromotion = { kind: "check" | "policy"; target: string; why: string };

export type LessonRecord = {
  id: string;
  summary: string;
  body: string;
  evidence: LessonEvidence[];
  kind: LessonKind;
  scope: string;
  status: LessonStatus;
  seen_in: string[];
  key?: string;
  promotion?: LessonPromotion;
  reject_reason?: string;
  created_at: number;
  updated_at: number;
};

export type LessonSummary = Omit<LessonRecord, "body">;
export type LessonFile = { version: 1; lessons: LessonRecord[] };
export type LessonCandidate = {
  summary: string;
  body: string;
  evidence: LessonEvidence[];
  kind: LessonKind;
  scope: string;
  key: string;
};

export function lessonError(message: string, status = 400): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function validEvidence(raw: unknown): raw is LessonEvidence {
  if (!isRecord(raw)) return false;
  if (typeof raw.session_id !== "string" || !raw.session_id.trim()) return false;
  if (typeof raw.turn_id !== "string" || !raw.turn_id.trim()) return false;
  for (const key of ["receipt", "proof", "file"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "string") return false;
  }
  return true;
}

export function validRecord(raw: unknown): raw is LessonRecord {
  if (!isRecord(raw)) return false;
  if (typeof raw.id !== "string" || !/^[A-Za-z0-9_-]+$/.test(raw.id)) return false;
  if (typeof raw.summary !== "string" || !raw.summary.trim()) return false;
  if (typeof raw.body !== "string") return false;
  if (typeof raw.scope !== "string" || !raw.scope.trim()) return false;
  if (!LESSON_KINDS.includes(raw.kind as LessonKind)) return false;
  if (!LESSON_STATUSES.includes(raw.status as LessonStatus)) return false;
  if (!Array.isArray(raw.evidence) || raw.evidence.length === 0 || !raw.evidence.every(validEvidence)) return false;
  if (!Array.isArray(raw.seen_in) || !raw.seen_in.every((s) => typeof s === "string" && s.trim())) return false;
  if (typeof raw.created_at !== "number" || typeof raw.updated_at !== "number") return false;
  if (raw.promotion !== undefined) {
    if (!isRecord(raw.promotion)) return false;
    if (raw.promotion.kind !== "check" && raw.promotion.kind !== "policy") return false;
    if (typeof raw.promotion.target !== "string" || typeof raw.promotion.why !== "string") return false;
  }
  if (raw.reject_reason !== undefined && typeof raw.reject_reason !== "string") return false;
  return true;
}

export function evidenceKey(e: LessonEvidence): string {
  return JSON.stringify([e.session_id, e.turn_id, e.receipt || "", e.proof || "", e.file || ""]);
}
