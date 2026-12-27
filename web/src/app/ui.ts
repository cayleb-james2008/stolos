// The few places one part of the screen opens another.
import { createContext, useContext } from "react";
import type { DrawerId } from "@/lib/types";
import type { Actions } from "./useActions.ts";

export type Ui = {
  actions: Actions;
  /** Put words into the message box of the open run, for him to finish. */
  write: (text: string) => void;
  showDiff: (turn: string, path?: string) => void;
  showHelper: (id: string) => void;
  openSettings: () => void;
  openModels: () => void;
  /** Bring the full question into view in the chat. */
  showAsk: (id: string) => void;
  activeDrawer: DrawerId | null;
  openDrawer: (id: DrawerId) => void;
  toggleDrawer: (id: DrawerId) => void;
  closeDrawer: () => void;
};

export const UiContext = createContext<Ui | null>(null);
export function useUi(): Ui {
  const ui = useContext(UiContext);
  if (!ui) throw new Error("UiContext is missing");
  return ui;
}
