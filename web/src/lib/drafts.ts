// What he has typed and not sent, one text per run. It lives outside the screen's state on purpose: a letter
// redraws the message box and nothing else, however long the chat above it is.
import { useSyncExternalStore } from "react";
import type { PromptImage } from "./types.ts";

export type Draft = { text: string; images: PromptImage[] };
export const NO_DRAFT: Draft = { text: "", images: [] };
/** The box on the screen before there is a run. */
export const FRESH = "new";

const drafts = new Map<string, Draft>();
const watchers = new Set<() => void>();

export function watchDrafts(tell: () => void): () => void {
  watchers.add(tell);
  return () => void watchers.delete(tell);
}

export const draftOf = (run: string): Draft => drafts.get(run) ?? NO_DRAFT;

export function setDraft(run: string, next: Draft | ((now: Draft) => Draft)): void {
  const draft = typeof next === "function" ? next(draftOf(run)) : next;
  if (draft.text || draft.images.length) drafts.set(run, draft);
  else drafts.delete(run);
  for (const tell of [...watchers]) tell();
}

/** The runs that have something typed and not sent. Its caller is redrawn only when that set changes. */
export const useDrafted = (): string => useSyncExternalStore(watchDrafts, () => [...drafts.keys()].sort().join(" "));

/** Redraws its caller with every letter: for the message box only. */
export const useDraft = (run: string): Draft => useSyncExternalStore(watchDrafts, () => draftOf(run));
