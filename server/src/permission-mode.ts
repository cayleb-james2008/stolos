export type PermissionMode = "ask" | "auto" | "full-access";

/** New runs default to Auto. Stored runs keep their saved mode; missing or unknown values stay strict Ask. */
export const DEFAULT_NEW_RUN_MODE: PermissionMode = "auto";

export function isPermissionMode(value: unknown): value is PermissionMode {
  return value === "ask" || value === "auto" || value === "full-access";
}

export function normalizePermissionMode(value: unknown): PermissionMode {
  return isPermissionMode(value) ? value : "ask";
}

export function modeRunsReversible(mode: PermissionMode): boolean {
  return mode === "auto" || mode === "full-access";
}

export function modeRunsOneWay(mode: PermissionMode): boolean {
  return mode === "full-access";
}
