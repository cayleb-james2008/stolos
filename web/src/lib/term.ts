// What the terminal keeps for each run, and how it shows what a command wrote: there is no terminal behind it, so
// control codes are taken out, four colours stay, and a line that was rewritten shows its last state.
export type TermLine = { id: number; stream: "stdout" | "stderr" | "input" | "info"; text: string; /** The command of this line, by the name it was sent under. */ job?: number; /** He ended it. */ stopped?: boolean };
/** A command the shell has: it runs once it has a time it began, and waits until then. */
export type Job = { n: number; command: string; startedAt?: number };
export type Tone = "" | "good" | "bad" | "warn" | "blue";
/** `seen` is the number of the last thing of this shell that is in `lines`. `running` is the command that runs, and
 *  `asked` those he has told to stop. */
export type Kept = { lines: TermLine[]; cmd: string; history: string[]; at: number; pid: number | null; seen: number; running?: number; asked: number[] };

const kept = new Map<string, Kept>();
/** The output, the half-typed command and the history of one run's terminal. It outlasts the drawer. */
export function keptFor(run: string): Kept {
  let found = kept.get(run);
  if (!found) kept.set(run, (found = { lines: [], cmd: "", history: [], at: -1, pid: null, seen: 0, asked: [] }));
  return found;
}

/** The lines of these commands say that he stopped them. */
export const stoppedLines = (lines: TermLine[], jobs: (number | undefined)[]): TermLine[] =>
  lines.map((line) => (line.job && jobs.includes(line.job) ? { ...line, stopped: true } : line));

const MOST = 200_000;
const PART = 8_000;

/** Adds what arrived. Chunks of one stream stay together, so that a code split between two is still read. */
export function join(lines: TermLine[], stream: TermLine["stream"], text: string, job?: number): TermLine[] {
  const last = lines.at(-1);
  const joins = last?.stream === stream && stream !== "input" && (last.text.length < PART || (!last.text.endsWith("\n") && last.text.length < MOST / 4));
  const next = joins ? [...lines.slice(0, -1), { ...last!, text: last!.text + text }] : [...lines, { id: (last?.id ?? 0) + 1, stream, text, ...(job ? { job } : {}) }];
  let size = next.reduce((n, line) => n + line.text.length, 0);
  let from = 0;
  while (size > MOST && from < next.length - 1) size -= next[from++]!.text.length;
  return from ? next.slice(from) : next;
}

// A colour or cursor code, a window title, a character set, one cut off at the end, or any other escape.
const CODE = /\x1b\[([0-9;?]*)[ -/]*([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b(?:\[[0-9;?]*|\][^\x07]*)?$|\x1b./g;
const TONES: Record<number, Tone> = { 31: "bad", 32: "good", 33: "warn", 34: "blue", 36: "blue", 91: "bad", 92: "good", 93: "warn", 94: "blue", 96: "blue" };

function toneAfter(codes: string, before: Tone): Tone {
  let tone = before;
  const all = codes.split(";").map(Number);
  for (let i = 0; i < all.length; i++) {
    const n = all[i]!;
    // A colour out of the long list is shown as plain text; its numbers are not codes of their own.
    if (n === 38 || n === 48) i += all[i + 1] === 2 ? 4 : 2;
    if (n === 0 || n === 38 || n === 39) tone = "";
    else if (TONES[n]) tone = TONES[n];
  }
  return tone;
}

export function paint(raw: string): Array<{ text: string; tone: Tone }> {
  const out: Array<{ text: string; tone: Tone }> = [];
  let tone: Tone = "";
  let from = 0;
  const lines = raw.replace(/\r\n/g, "\n").replace(/[^\n]*\r(?=[^\n])/g, "");
  const add = (text: string) => {
    const plain = text.replace(/[\x00-\x08\x0b-\x1a\x1c-\x1f\x7f]/g, "");
    if (!plain) return;
    if (out.at(-1)?.tone === tone) out.at(-1)!.text += plain;
    else out.push({ text: plain, tone });
  };
  for (const found of lines.matchAll(CODE)) {
    add(lines.slice(from, found.index));
    if (found[2] === "m") tone = toneAfter(found[1]!, tone);
    from = found.index + found[0].length;
  }
  add(lines.slice(from));
  return out;
}