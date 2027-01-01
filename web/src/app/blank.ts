// A run with nothing in it: nothing sent, nothing typed. It is not listed unless it is the open one. One that holds
// words he has not sent stays, named by how they begin.
import { useMemo, useSyncExternalStore } from "react";
import { draftOf, watchDrafts } from "@/lib/drafts";
import { firstWords, UNTITLED } from "@/lib/format";
import type { SessionRec } from "@/lib/types";

const unused = (r: SessionRec) => !r.turns && r.status === "idle" && (!r.title || r.title === UNTITLED);
const typed = (id: string): boolean => Boolean(draftOf(id).text.trim() || draftOf(id).images.length);
export const isBlank = (r: SessionRec): boolean => unused(r) && !typed(r.id);

const begins = (id: string) => (draftOf(id).text.trim() ? firstWords(draftOf(id).text.trim()) : "");

/** The runs to show: what the list, the search and the arrow keys know of. */
export function useListed(sessions: SessionRec[] | undefined, openId: string | null, wanted: string | null): SessionRec[] {
  const here = (r: SessionRec) => r.id === openId || r.id === wanted;
  // The open run is left out of this: a letter typed there redraws the message box and nothing else.
  const key = useSyncExternalStore(watchDrafts, () => JSON.stringify((sessions ?? []).filter((r) => unused(r) && !here(r) && typed(r.id)).map((r) => [r.id, begins(r.id)])));
  return useMemo(() => {
    const words = new Map<string, string>(JSON.parse(key));
    return (sessions ?? []).flatMap((r) => (!unused(r) || here(r) ? [r] : words.has(r.id) ? [{ ...r, title: words.get(r.id) || r.title }] : []));
  }, [sessions, key, openId, wanted]);
}
