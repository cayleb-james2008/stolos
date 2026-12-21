import type { SessionRec } from "@/lib/types";
import type { ThemeMode } from "@/ide/dialogs/shared";

export const THEME_KEY = "fleet-ide-theme";

export function errText(e: unknown): string {
  return String((e as Error)?.message || e || "unknown error");
}

export function staleOpenError(): Error {
  const err = new Error("stale open");
  (err as { stale?: boolean }).stale = true;
  return err;
}

export function isStaleOpen(e: unknown): boolean {
  return Boolean(e && typeof e === "object" && (e as { stale?: boolean }).stale);
}

export function upsertSession(list: SessionRec[], s: SessionRec): SessionRec[] {
  const found = list.some((x) => x.id === s.id);
  const next = found ? list.map((x) => (x.id === s.id ? { ...x, ...s } : x)) : [s, ...list];
  return next.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function verdictLabel(verdict: string): string {
  switch (verdict) {
    case "VERIFIED":
      return "VERIFIED";
    case "NEEDS_CHECK":
      return "NEEDS CHECK";
    case "UNPROVEN":
      return "UNPROVEN";
    case "FAILED":
      return "FAILED";
    case "CHECK_PASSED":
      return "CHECK PASSED";
    case "CHECK_FAILED":
      return "CHECK FAILED";
    case "NOT VERIFIED":
      return "NOT VERIFIED";
    case "INCONCLUSIVE":
      return "INCONCLUSIVE";
    case "DONE":
      return "DONE";
    case "NO_CHANGES":
      return "NO CHANGES";
    default:
      return verdict;
  }
}

export function readThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === "system" || v === "light" || v === "dark") return v;
  } catch {
    // storage can be unavailable
  }
  return "system";
}
