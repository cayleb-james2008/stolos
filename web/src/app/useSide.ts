// The one side beside the chat: whether it is there, which of its six tabs shows, and what in it he picked. It comes
// by itself when a run has a plan or a crew. Opened by hand it stays for every run until he closes it, and in the run
// he closed it in it stays closed until he opens it there. Each run keeps the tab he chose in it, also after a reload;
// one he never chose in shows Fleet. It never takes the cursor. On a narrow window it is a sheet over the chat instead.
import { useCallback, useState } from "react";
import type { DiffTarget } from "@/components/dialogs/DiffDialog";
import { toMessageBox, useStored } from "@/lib/hooks";
import { usePresence } from "@/lib/motion";
import type { SideTab } from "@/lib/types";

/** Where the side at its least no longer fits beside a chat of 420 px, it lies over the chat. */
export const SIDE_COVERS = "(max-width: 799px)";
/** Where the run list no longer fits beside the two, it gives way while the side shows. */
export const LIST_YIELDS = "(max-width: 1261px)";

/** What he uses like a tool: picking one of these keeps the side open. */
const TOOLS: SideTab[] = ["files", "preview", "terminal"];

/** A tab chosen by click or key: his next words are for the work, so the cursor goes (or stays) in the message box. */
export const backToWords = () => requestAnimationFrame(toMessageBox);

export function useSide({ openId, crew, empty, narrow }: {
  openId: string | null;
  crew: boolean;
  empty: boolean;
  narrow: boolean;
}) {
  const [keep, setKeep] = useStored("stolos.panel-kept", false);
  const [here, setHere] = useState<boolean | null>(null);
  /** The runs he closed it in. */
  const [shut, setShut] = useStored<string[]>("stolos.panel-shut", []);
  const closedHere = Boolean(openId && shut.includes(openId));
  const [sheet, setSheet] = useState<"runs" | "side" | null>(null);
  const [helper, setHelper] = useState<string | null>(null);
  const [diff, setDiff] = useState<DiffTarget | null>(null);
  /** The tab chosen in each run. */
  const [tabs, setTabs] = useStored<Record<string, SideTab>>("stolos.panel-tabs", {});
  /** What was chosen in run `id`, or nothing any more. */
  const keepTab = useCallback((id: string, next: SideTab | undefined) => {
    const others = Object.entries(tabs).filter(([run]) => run !== id);
    setTabs(Object.fromEntries([...others, ...(next ? [[id, next] as const] : [])].slice(-300)));
  }, [tabs, setTabs]);

  // A helper or a file he had opened belonged to the run before. A run not yet begun keeps the side as it was.
  const [scene, setScene] = useState(openId);
  const [was, setWas] = useState(false);
  if (scene !== openId) {
    setScene(openId);
    setHere(was && empty && openId && !closedHere ? true : null);
    setHelper(null);
    setDiff(null);
  }

  const tab: SideTab = (openId && tabs[openId]) || "fleet";
  const shown = narrow ? sheet === "side" : here ?? (!closedHere && (keep ? Boolean(openId) : !empty && crew));
  if (scene === openId && was !== shown) setWas(shown);
  // In a window that got another size it is there or gone at once, so the chat is not squeezed for a moment.
  const how = usePresence(!narrow && shown, openId + " " + narrow);

  const pick = useCallback((next: SideTab) => openId && keepTab(openId, next), [openId, keepTab]);
  /** His first words went from one new run to another: what he had on the screen goes with them. */
  const carry = (from: string, to: string) => keepTab(to, tabs[from]);
  /** A run that is new to him again. */
  const forget = (id: string) => keepTab(id, undefined);
  const closeIn = useCallback((closed: boolean) => {
    if (openId) setShut([...shut.filter((id) => id !== openId), ...(closed ? [openId] : [])].slice(-200));
  }, [openId, shut, setShut]);
  /** On a tab, by his hand unless it `stays` only for this run. */
  const open = useCallback((next: SideTab, stays = true) => {
    pick(next);
    if (narrow) return setSheet("side");
    setHere(true);
    closeIn(false);
    if (stays) setKeep(true);
  }, [narrow, pick, setKeep, closeIn]);
  const close = () => {
    if (narrow) return setSheet(null);
    if (document.activeElement?.closest(".beside")) toMessageBox();
    setHere(false);
    setKeep(false);
    closeIn(true);
  };
  /** The button in the corner. */
  const toggle = () => {
    if (shown) return close();
    if (narrow) return setSheet("side");
    setHere(true);
    setKeep(true);
    closeIn(false);
  };
  /** A key or a line of Ctrl+K: the side on that tab, or shut when it is already showing. */
  const press = (next: SideTab) => {
    if (!openId) return;
    if (shown && tab === next) return close();
    open(next);
    backToWords();
  };
  /** A tab in the side's own row. */
  const choose = (next: SideTab) => (TOOLS.includes(next) ? open(next) : pick(next));

  return { sheet, setSheet, tab, shown, how, open, toggle, press, choose, carry, forget, helper, setHelper, diff, setDiff };
}