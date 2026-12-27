// Per-engine sandbox mount hook for ACP engines (Lane 1 implements full overlay mounts).
import type { EngineKind } from "./types.ts";

export type AcpBoxSpec = {
  engine: EngineKind;
  runDir?: string;
  extraReadOnly?: { from: string; to: string }[];
  writableDirs?: string[];
};

/** Returns extra bubblewrap mount arguments for an ACP engine. */
export function acpMounts(_spec: AcpBoxSpec): string[] {
  return [];
}
