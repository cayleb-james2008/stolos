import { useEffect } from "react";
import { useStored, useMediaQuery } from "@/lib/hooks";
import { still } from "@/lib/motion";

export type Theme = "system" | "light" | "dark";
export const THEMES: Array<[Theme, string]> = [["system", "System"], ["light", "Light"], ["dark", "Dark"]];

export function useTheme() {
  const [theme, setTheme] = useStored<Theme>("stolos.theme", "system");
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  useEffect(() => {
    const look = document.documentElement.dataset;
    const next = theme === "dark" || (theme === "system" && systemDark) ? "dark" : "light";
    const put = () => void (look.theme = next);
    // The first look, and one that changes nothing, are just there.
    if (!look.theme || look.theme === next || still() || !document.startViewTransition) put();
    else document.startViewTransition(put);
  }, [theme, systemDark]);
  return { theme, setTheme };
}
