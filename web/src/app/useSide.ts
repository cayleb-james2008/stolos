// The one side beside the chat: whether it is there, which of its six tabs shows, and what in it he picked. It comes
// by itself when a run has a plan or a crew. Opened by hand it stays for every run until he closes it. A run left and
// opened again shows the tab he had. On a narrow window it is a sheet over the chat instead.
import { useCallback, useRef, useState } from "react";
import type { DiffTarget } from "@/components/dialogs/DiffDialog";
import { toMessageBox, useStored } from "@/lib/hooks";
import { usePresence } from "@/lib/motion";
import type { SideTab } from "@/lib/types";

/** What he uses like a tool: picking one of these keeps the side open. */
const TOOLS: SideTab[] = ["files", "preview", "terminal"];

/** Where his next words go once a tab is chosen: the message box, on Terminal its command line. */
export const cursorTo = (tab: SideTab) =>
  requestAnimationFrame(() => {
    if (tab === "terminal") document.querySelector<HTMLInputElement>('input[aria-label="Terminal command"]')?.focus();
    else toMessageBox();
  });

export function useSide({ openId, crew, empty, narrow, about }: {
  openId: string | null;
  crew: boolean;
  empty: boolean;
  narrow: boolean;
  /** The tab that says most about the run, until he picks one. */
  about: SideTab;
}) {
  const [keep, setKeep] = useStored("stolos.panel-kept", false);
  const [here, setHere] = useState<boolean | null>(null);
  const [sheet, setSheet] = useState<"runs" | "side" | null>(null);
  const [picked, setPicked] = useState<SideTab | null>(null);
  const [helper, setHelper] = useState<string | null>(null);
  const [diff, setDiff] = useState<DiffTarget | null>(null);
  /** The tab the open run had when he left it, until he picks one here. */
  const [back, setBack] = useState<SideTab | null>(null);
  const had = useRef(new Map<string, SideTab>());
  const last = useRef<SideTab | null>(null);

  // A helper or a file he had opened belonged to the run before. A run not yet begun keeps the side as it was.
  const [scene, setScene] = useState(openId);
  const [was, setWas] = useState(false);
  if (scene !== openId) {
    if (scene && last.current) had.current.set(scene, last.current);
    last.current = null;
    setScene(openId);
    setBack((openId && had.current.get(openId)) || null);
    setHere(was && empty && openId ? true : null);
    setHelper(null);
    setDiff(null);
  }

  const tab = back ?? picked ?? about;
  const shown = narrow ? sheet === "side" : here ?? (keep ? Boolean(openId) : !empty && crew);
  if (scene === openId) {
    if (was !== shown) setWas(shown);
    if (shown) last.current = tab;
  }
  const how = usePresence(!narrow && shown, openId);

  const pick = useCallback((next: SideTab) => {
    setPicked(next);
    setBack(null);
  }, []);
  /** On a tab, by his hand unless it `stays` only for this run. */
  const open = useCallback((next: SideTab, stays = true) => {
    pick(next);
    if (narrow) return setSheet("side");
    setHere(true);
    if (stays) setKeep(true);
  }, [narrow, pick, setKeep]);
  const close = () => {
    if (narrow) return setSheet(null);
    if (document.activeElement?.closest(".beside")) toMessageBox();
    setHere(false);
    setKeep(false);
  };
  /** The button in the corner. */
  const toggle = () => {
    if (shown) return close();
    if (narrow) return setSheet("side");
    setHere(true);
    setKeep(true);
  };
  /** A key or a line of Ctrl+K: the side on that tab, or shut when it is already showing. */
  const press = (next: SideTab) => {
    if (!openId) return;
    if (shown && tab === next) return close();
    open(next);
    if (next === "terminal") cursorTo(next);
  };
  /** A tab in the side's own row. */
  const choose = (next: SideTab) => (TOOLS.includes(next) ? open(next) : pick(next));

  return { sheet, setSheet, tab, shown, how, open, toggle, press, choose, helper, setHelper, diff, setDiff };
}