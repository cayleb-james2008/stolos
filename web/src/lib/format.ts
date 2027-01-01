import { chatName, isPoorName } from "../../../opencode/gui/names.ts";
import { headline } from "../../../opencode/gui/parse.ts";

export function timeAgo(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 60) return "now";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  return h < 24 ? h + "h" : Math.floor(h / 24) + "d";
}

export function clock(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** A run is named by its first words; the skill it was started with is not part of the name. */
export const UNTITLED = "Untitled run";

export function runTitle(title: string | undefined): string {
  const words = isPoorName(title ?? "") ? chatName(title!, 200) : headline(title ?? "");
  return !words || words === UNTITLED ? "New run" : words;
}

/** The name a run gets from his first message, as the server gives it a moment later. */
export function firstWords(text: string): string {
  return chatName(text) || "Image prompt";
}

/** A text with headings of its own, code between fences, or a list with bold or code in it: a page he pasted or a program
 *  wrote, not words he said. */
export const isPage = (text: string): boolean =>
  /^#{1,4}[ \t]+\S/m.test(text) || /^```/m.test(text) || (/^\s*[-*] \S/m.test(text) && (text.match(/\*\*[^*\n]+\*\*|`[^`\n]+`/g) ?? []).length > 1);
/** So much longer than what a folded one shows that folding it is worth a click. */
export const isLong = (text: string): boolean => text.length > 1600 || text.split("\n").length > 24;

export function maskHome(p: string, home?: string | null): string {
  const h = (home || "").replace(/\/+$/, "");
  return h && (p === h || p.startsWith(h + "/")) ? "~" + p.slice(h.length) : p;
}

/** An agent's text as plain lines, for a short preview. */
export const withoutMarks = (text: string): string =>
  text.replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1").replace(/\*\*|`+/g, "").replace(/^\s*(#{1,6}|[-*])\s+/gm, "").replace(/\n\s*\n/g, "\n").trim();

const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
/** 1234567 as "1.2M": how big, not how many exactly. */
export const compactNumber = (n: number): string => COMPACT.format(n);

/** When an allowance resets, in words. */
export function resetsIn(at: string, now = Date.now()): string {
  const ts = Date.parse(at);
  if (!Number.isFinite(ts)) return "";
  const min = Math.max(1, Math.round((ts - now) / 60_000));
  if (min < 60) return "resets in " + min + " min";
  if (min < 48 * 60) return "resets in " + Math.round(min / 60) + " h";
  return "resets " + new Date(ts).toLocaleDateString([], { day: "numeric", month: "short" });
}
