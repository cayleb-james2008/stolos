import type { ConfigOption, SessionRec } from "../types.ts";

/** How much a run may do without asking. */
const MODES = [
  { value: "auto", name: "Auto" },
  { value: "ask", name: "Ask first" },
  { value: "full-access", name: "Whole computer" },
];

export const isMode = (value: unknown): boolean => MODES.some((o) => o.value === value);
export const modeName = (value: string): string => MODES.find((o) => o.value === value)?.name ?? value;
export const modeOf = (rec: SessionRec): string => (isMode(rec.mode) ? rec.mode! : "ask");
export const modeOption = (rec: SessionRec): ConfigOption => ({ id: "mode", name: "Mode", category: "mode", type: "select", currentValue: modeOf(rec), options: MODES });
