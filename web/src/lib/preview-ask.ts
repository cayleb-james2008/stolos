// The address each run's preview has open, whether typed there or clicked in the chat. It outlasts the drawer.
import { useCallback, useSyncExternalStore } from "react";

const open = new Map<string, string>();
const watching = new Set<() => void>();
let clicks = 0;
const watch = (notify: () => void) => (watching.add(notify), () => void watching.delete(notify));

export const previewOf = (run: string): string | undefined => open.get(run);
export const keepPreview = (run: string, address: string): void => void open.set(run, address);
/** Goes up with every address clicked in the chat, so that the drawer shows it, again if it is the same one. */
export const usePreviewClicks = (): number => useSyncExternalStore(watch, () => clicks);

/** A local address clicked in the chat opens beside the chat; `apart` asks for a window of its own. */
export function useLocalLinks(run: string | null, openDrawer: (id: "preview") => void, inWindow: (address: string) => unknown) {
  return useCallback(
    (address: string, apart?: boolean) => {
      if (apart || !run) return void inWindow(address);
      keepPreview(run, address);
      clicks++;
      watching.forEach((notify) => notify());
      openDrawer("preview");
    },
    [run, openDrawer, inWindow],
  );
}