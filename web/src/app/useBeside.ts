// What stands beside the chat, and what in it he picked. The panel comes by itself when a run has a plan or a crew.
// Opened by hand it stays for every run, until he closes it, and the tab he picked stays with it. A panel on the
// screen stays through New run. On a narrow screen it is a sheet over the chat instead.
import { useCallback, useState } from "react";
import type { DiffTarget } from "@/components/dialogs/DiffDialog";
import type { Tab } from "@/components/side/Panel";
import { useStored } from "@/lib/hooks";
import { usePresence } from "@/lib/motion";

export function useBeside({ openId, crew, empty, narrow }: { openId: string | null; crew: boolean; empty: boolean; narrow: boolean }) {
  const [keep, setKeep] = useStored("stolos.panel-kept", false);
  const [here, setHere] = useState<boolean | null>(null);
  const [sheet, setSheet] = useState<"runs" | "panel" | null>(null);
  // Null until he picks one: the panel then shows what the run is about.
  const [tab, setTab] = useState<Tab | null>(null);
  const [helper, setHelper] = useState<string | null>(null);
  const [diff, setDiff] = useState<DiffTarget | null>(null);

  // A helper or a file he had opened belonged to the run before. A run not yet begun keeps the panel as it was.
  const [scene, setScene] = useState(openId);
  const [was, setWas] = useState(false);
  if (scene !== openId) {
    setScene(openId);
    setHere(was && empty && openId ? true : null);
    setHelper(null);
    setDiff(null);
  }

  const shown = narrow ? sheet === "panel" : here ?? (keep ? Boolean(openId) : !empty && crew);
  if (scene === openId && was !== shown) setWas(shown);
  const how = usePresence(!narrow && shown, openId);
  const show = useCallback(() => (narrow ? setSheet("panel") : setHere(true)), [narrow]);
  const toggle = () => {
    if (narrow) return setSheet(shown ? null : "panel");
    setHere(!shown);
    setKeep(!shown);
  };
  return { sheet, setSheet, tab, setTab, helper, setHelper, diff, setDiff, shown, how, show, toggle };
}