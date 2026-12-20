export const TOOL_PATH_KEYS = ["path", "file_path", "filePath", "target", "file", "filename"] as const;
export const TOOL_COMMAND_KEYS = ["command", "cmd", "script", "command_line"] as const;

export type ToolInputRecord = Record<string, unknown>;

/** Return the first string value for keys in order. Empty strings follow the caller's policy. */
export function firstStringField(record: ToolInputRecord, keys: readonly string[], skipEmpty: boolean): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && (!skipEmpty || value !== "")) return value;
  }
  return undefined;
}

/** Join an array tool input with String() per item; non-arrays return undefined. */
export function joinStringArray(value: unknown, separator: string): string | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map(String).join(separator);
}
