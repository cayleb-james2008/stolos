import { useEffect } from "react";
import { useStored, useMediaQuery } from "@/lib/hooks";

export type Theme = "system" | "light" | "dark";
export const THEMES: Array<[Theme, string]> = [["system", "System"], ["light", "Light"], ["dark", "Dark"]];

export function useTheme() {
  const [theme, setTheme] = useStored<Theme>("stolos.theme", "system");
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  useEffect(() => {
    document.documentElement.dataset.theme = theme === "dark" || (theme === "system" && systemDark) ? "dark" : "light";
  }, [theme, systemDark]);
  return { theme, setTheme };
}
