import type { ConfigOption, SessionRec } from "@/lib/types";

export type PermissionMode = "ask" | "auto" | "full-access";

export function isPermissionMode(value: unknown): value is PermissionMode {
  return value === "ask" || value === "auto" || value === "full-access";
}

export function permissionModeLabel(value: unknown): string {
  if (value === "full-access") return "Full access";
  if (value === "auto") return "Auto";
  return "Ask";
}

export function resolvePermissionMode(
  configOptions: ConfigOption[],
  session: SessionRec | null | undefined,
  fallback: PermissionMode = "ask",
): PermissionMode {
  const configured = configOptions.find((o) => o.id === "mode")?.currentValue;
  if (isPermissionMode(configured)) return configured;
  if (isPermissionMode(session?.mode)) return session.mode;
  return fallback;
}
