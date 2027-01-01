// What he has typed and not sent, one text per run. It lives outside the screen's state on purpose: a letter
// redraws the message box and nothing else, however long the chat above it is. The words are kept in the browser too, so
// a closed window does not lose them; pictures are too big for that and last as long as the page.
import { useSyncExternalStore } from "react";
import type { PromptImage } from "./types.ts";

export type Draft = { text: string; images: PromptImage[] };
export const NO_DRAFT: Draft = { text: "", images: [] };
/** The box on the screen before there is a run. */
export const FRESH = "new";

const KEPT = "stolos.unsent";

function kept(): Record<string, string> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEPT) ?? "{}");
    return all && typeof all === "object" ? Object.fromEntries(Object.entries(all).filter(([, text]) => text && typeof text === "string")) : {};
  } catch {
    return {};
  }
}

/** Only this run's words change there: another window may hold others. */
function keep(run: string, text: string): void {
  const all = kept();
  if ((all[run] ?? "") === text) return;
  if (text) all[run] = text;
  else delete all[run];
  try {
    localStorage.setItem(KEPT, JSON.stringify(all));
  } catch {
    /* a private window or a full store: they last as long as the page */
  }
}

const drafts = new Map<string, Draft>(Object.entries(kept()).map(([run, text]) => [run, { text, images: NO_DRAFT.images }]));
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
  keep(run, draft.text);
  for (const tell of [...watchers]) tell();
}

const said = (d: Draft): boolean => Boolean(d.text.trim() || d.images.length);
/** A run that went away elsewhere leaves what he had typed in it. Says whether there was anything. */
export function keepWords(run: string): boolean {
  const words = draftOf(run);
  setDraft(run, NO_DRAFT);
  if (said(words)) setDraft(FRESH, (now) => ({ text: [now.text, words.text].filter(Boolean).join("\n"), images: [...now.images, ...words.images] }));
  return said(words);
}
/** Such words come back in the next empty run he opens. */
export function takeWords(run: string): void {
  const words = draftOf(FRESH);
  if (!said(words) || said(draftOf(run))) return;
  setDraft(run, words);
  setDraft(FRESH, NO_DRAFT);
}

/** The runs that have something typed and not sent. Its caller is redrawn only when that set changes. */
export const useDrafted = (): string => useSyncExternalStore(watchDrafts, () => [...drafts.keys()].sort().join(" "));

/** Redraws its caller with every letter: for the message box only. */
export const useDraft = (run: string): Draft => useSyncExternalStore(watchDrafts, () => draftOf(run));
