export const SHELL = "max-w-[520px] gap-3 rounded-xl border border-hairline bg-surface p-5 text-ink shadow-lift sm:rounded-xl";

export function errorText(e: unknown): string {
  return String((e as Error)?.message || e || "unknown error");
}

export type ThemeMode = "system" | "light" | "dark";
