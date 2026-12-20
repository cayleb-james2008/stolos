import { useEffect, useState } from "react";
import type { ThemeMode } from "@/ide/dialogs/shared";
import { THEME_KEY, readThemeMode } from "@/ide/appHelpers";

export type AppTheme = {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  theme: "light" | "dark";
};

export function useAppTheme(): AppTheme {
  const [themeMode, setThemeMode] = useState<ThemeMode>(readThemeMode);
  const [systemDark, setSystemDark] = useState(
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)").matches : false),
  );

  const theme: "light" | "dark" = themeMode === "system" ? (systemDark ? "dark" : "light") : themeMode;

  useEffect(() => {
    document.documentElement.setAttribute("data-world", "fleet");
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, themeMode);
    } catch {
      // ignore
    }
  }, [themeMode]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return { themeMode, setThemeMode, theme };
}
