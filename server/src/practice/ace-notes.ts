// ACE (Agentic Context Engineering) working notes & atomic counted bullets.
// Task-local working notes live only in memory per session (evaporate on session end unless promoted).
// Atomic bullets persist helpful/harmful evidence counts per model_key with time decay and pruning.
import fs from "node:fs";
import path from "node:path";
import { redactSecrets } from "../project-memory.ts";
import { uid, writePrivateFileSync } from "../util.ts";

export type WorkingNote = {
  id: string;
  at: number;
  tag: "observation" | "hypothesis" | "trap" | "decision";
  text: string;
};

export type AceBullet = {
  id: string;
  text: string;
  projectId: string | null;
  helpful_count: number;
  harmful_count: number;
  evidence_run_ids: string[];
  model_key: string;
  created_at: number;
  last_used_at: number;
  promoted?: boolean;
};

const DAY_MS = 86_400_000;
const HALF_LIFE_DAYS = 30;
const MAX_NOTE_CHARS = 280;
const MAX_SESSION_NOTES = 24;

/** Ephemeral task-local working notes that evaporate when a session closes unless promoted. */
export class SessionAceNotes {
  private bySession = new Map<string, WorkingNote[]>();

  add(sessionId: string, rawText: string, tag: WorkingNote["tag"] = "observation", now = Date.now()): WorkingNote | null {
    const text = redactSecrets(rawText).replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_CHARS);
    if (!text) return null;
    const list = this.bySession.get(sessionId) ?? [];
    if (list.some((n) => n.text === text)) return list.find((n) => n.text === text)!;
    const note: WorkingNote = { id: uid("ace"), at: now, tag, text };
    list.push(note);
    if (list.length > MAX_SESSION_NOTES) list.shift();
    this.bySession.set(sessionId, list);
    return note;
  }

  list(sessionId: string): WorkingNote[] {
    return [...(this.bySession.get(sessionId) ?? [])];
  }

  /** Evaporate all ephemeral working notes for a completed/closed session. */
  evaporate(sessionId: string): number {
    const count = this.bySession.get(sessionId)?.length ?? 0;
    this.bySession.delete(sessionId);
    return count;
  }

  hasSession(sessionId: string): boolean {
    return this.bySession.has(sessionId);
  }
}

/** Time-decayed utility score for one atomic ACE bullet. */
export function bulletScore(bullet: AceBullet, now = Date.now()): number {
  const days = Math.max(0, (now - bullet.last_used_at) / DAY_MS);
  const decay = 0.5 ** (days / HALF_LIFE_DAYS);
  return (bullet.helpful_count - 1.5 * bullet.harmful_count) * decay;
}

/** Persistent store of atomic counted ACE bullets with evidence tracking, decay, and pruning. */
export class AceBulletStore {
  private file: string;
  private bullets: AceBullet[] = [];

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "ace-bullets.json");
    this.load();
  }

  private load(): void {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8")) as { bullets?: AceBullet[] };
      if (Array.isArray(parsed.bullets)) this.bullets = parsed.bullets;
    } catch {
      this.bullets = [];
    }
  }

  private save(): void {
    writePrivateFileSync(this.file + ".tmp", JSON.stringify({ version: 1, bullets: this.bullets }, null, 2));
    fs.renameSync(this.file + ".tmp", this.file);
  }

  all(): AceBullet[] {
    return this.bullets.map((b) => ({ ...b, evidence_run_ids: [...b.evidence_run_ids] }));
  }

  find(id: string): AceBullet | undefined {
    return this.bullets.find((b) => b.id === id);
  }

  /** Create or merge an atomic bullet from a promoted working note or verified friction fix. */
  upsert(input: { text: string; projectId: string | null; runId: string; modelKey: string; helpful?: boolean; now?: number }): AceBullet | null {
    const text = redactSecrets(input.text).replace(/\s+/g, " ").trim().slice(0, 240);
    if (!text) return null;
    const now = input.now ?? Date.now();
    const norm = text.toLowerCase();
    const existing = this.bullets.find((b) => b.projectId === input.projectId && b.model_key === input.modelKey && b.text.toLowerCase() === norm);
    if (existing) {
      if (input.helpful !== false) existing.helpful_count++;
      else existing.harmful_count++;
      if (input.runId && !existing.evidence_run_ids.includes(input.runId)) existing.evidence_run_ids.push(input.runId);
      existing.last_used_at = now;
      this.save();
      return { ...existing, evidence_run_ids: [...existing.evidence_run_ids] };
    }
    const bullet: AceBullet = {
      id: uid("bul"),
      text,
      projectId: input.projectId,
      helpful_count: input.helpful === false ? 0 : 1,
      harmful_count: input.helpful === false ? 1 : 0,
      evidence_run_ids: input.runId ? [input.runId] : [],
      model_key: input.modelKey,
      created_at: now,
      last_used_at: now,
    };
    this.bullets.push(bullet);
    this.save();
    return { ...bullet, evidence_run_ids: [...bullet.evidence_run_ids] };
  }

  recordFeedback(id: string, outcome: "helpful" | "harmful", runId: string, now = Date.now()): AceBullet | null {
    const b = this.find(id);
    if (!b) return null;
    if (outcome === "helpful") b.helpful_count++;
    else b.harmful_count++;
    if (runId && !b.evidence_run_ids.includes(runId)) b.evidence_run_ids.push(runId);
    b.last_used_at = now;
    this.save();
    return { ...b, evidence_run_ids: [...b.evidence_run_ids] };
  }

  /** Promote an ephemeral working note from a session into the counted bullet store. */
  promoteWorkingNote(notes: SessionAceNotes, sessionId: string, noteId: string, opts: { projectId: string | null; modelKey: string; now?: number }): AceBullet | null {
    const note = notes.list(sessionId).find((n) => n.id === noteId);
    if (!note) return null;
    return this.upsert({ text: note.text, projectId: opts.projectId, runId: sessionId, modelKey: opts.modelKey, helpful: true, now: opts.now });
  }

  /** Bullets with >= minEvidenceRuns clean evidence ready to become falsifiable AHE proposals. */
  promotionCandidates(minEvidenceRuns = 2): AceBullet[] {
    return this.bullets
      .filter((b) => !b.promoted && b.harmful_count === 0 && b.helpful_count >= minEvidenceRuns && b.evidence_run_ids.length >= minEvidenceRuns)
      .sort((a, b) => b.helpful_count - a.helpful_count || b.last_used_at - a.last_used_at);
  }

  markPromoted(id: string): boolean {
    const b = this.find(id);
    if (!b) return false;
    b.promoted = true;
    this.save();
    return true;
  }

  /** Prune bullets that are net-harmful or decayed below minScore after maxIdleDays. */
  prune(now = Date.now(), opts: { minScore?: number; maxIdleDays?: number } = {}): { kept: number; pruned: AceBullet[] } {
    const minScore = opts.minScore ?? 0.25;
    const maxIdleDays = opts.maxIdleDays ?? 45;
    const kept: AceBullet[] = [];
    const pruned: AceBullet[] = [];
    for (const b of this.bullets) {
      const score = bulletScore(b, now);
      const idleDays = (now - b.last_used_at) / DAY_MS;
      const harmful = b.harmful_count > b.helpful_count || (b.harmful_count >= 2 && score <= 0);
      const stale = idleDays >= maxIdleDays && score < minScore;
      if (harmful || stale) pruned.push(b);
      else kept.push(b);
    }
    if (pruned.length) {
      this.bullets = kept;
      this.save();
    }
    return { kept: kept.length, pruned };
  }
}
