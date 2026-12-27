// Progressive-disclosure IDE drawer state. Always starts closed so the calm 3-part workbench stays default.
import { useCallback, useEffect, useState } from "react";
import type { DrawerId } from "@/lib/types";

export type DrawerAction =
  | { type: "open"; id: DrawerId }
  | { type: "toggle"; id: DrawerId }
  | { type: "close" };

export function nextDrawer(current: DrawerId | null, action: DrawerAction): DrawerId | null {
  if (action.type === "close") return null;
  if (action.type === "open") return action.id;
  return current === action.id ? null : action.id;
}

export function useDrawers(openId: string | null) {
  const [active, setActive] = useState<DrawerId | null>(null);

  // When no session is open, keep workspace drawers closed.
  useEffect(() => {
    if (!openId) setActive(null);
  }, [openId]);

  const open = useCallback((id: DrawerId) => {
    setActive((cur) => nextDrawer(cur, { type: "open", id }));
  }, []);

  const toggle = useCallback((id: DrawerId) => {
    setActive((cur) => nextDrawer(cur, { type: "toggle", id }));
  }, []);

  const close = useCallback(() => {
    setActive((cur) => nextDrawer(cur, { type: "close" }));
  }, []);

  return { active, open, toggle, close };
}
