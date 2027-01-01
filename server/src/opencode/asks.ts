// What a chat in OpenCode waits for, as the card Stolos asks with, and his answer on the way back.
import { SKIPPED } from "../../../shared/skipped.ts";
import type { AskCard, AskOption } from "../run/asks.ts";
import { spoken } from "../../../opencode/gui/spoken.ts";
import { wouldDo } from "../../../opencode/gui/may.ts";
import { toAgent } from "../../../opencode/gui/words.ts";
import type { DiffPreview } from "./shapes.ts";
import { clip, diffOf, filesIn } from "./steps.ts";

export type Waiting = { kind: "permission" | "form"; raw: any; answers: Record<string, unknown> };

const MAY: Record<string, string> = {
  shell: "May it run this?", bash: "May it run this?", edit: "May it change this?", write: "May it write this?",
  external_directory: "May it work outside the project?", webfetch: "May it open this page?", read: "May it read this?",
};
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });

/** The question of a form that is next. Some only count after a certain answer to an earlier one. */
function field(w: Waiting): any {
  const fits = (f: any) => !f.hidden && !(f.key in w.answers) && (f.when ?? []).every((c: any) => (w.answers[c.key] === c.value) === (c.op !== "neq"));
  return (w.raw.fields ?? []).find(fits);
}

/** What would change, all of it in one: most of these are about one file. */
function change(metadata: unknown): DiffPreview | undefined {
  const all = filesIn(metadata).map(diffOf);
  if (all.length < 2) return all[0];
  const sum = (key: "additions" | "deletions") => all.reduce((n, d) => n + d[key], 0);
  return { path: all.length + " files", additions: sum("additions"), deletions: sum("deletions"), lines: all.flatMap((d) => [{ t: "hunk" as const, text: d.path }, ...d.lines]), truncated: all.some((d) => d.truncated) };
}

export const askId = (w: Waiting): string => (w.kind === "form" ? w.raw.id + ":" + (field(w)?.key ?? "") : w.raw.id);

/** What he says yes or no to: the same step asked for again is the same here. */
export const stepOf = ({ action, resources, metadata }: any): string => JSON.stringify([action, resources, metadata?.command, filesIn(metadata).map((f) => [f.file, f.patch])]);

/** `by`: the helper that asks, if it is one. Its question outlasts the answer that sent it out. */
export function cardOf(w: Waiting, by?: string): AskCard & { background?: true } {
  const from = by ?? "coordinator", background = by ? { background: true as const } : {};
  if (w.kind === "permission") {
    const { action, resources = [], metadata, message, save } = w.raw;
    const command = ["shell", "bash"].includes(action) ? String(metadata?.command ?? resources.join("\n")) : "";
    const diff = change(metadata), words = wouldDo(command), detail = clip([...(diff ? [] : resources), message].filter(Boolean).join("\n"), 2_000);
    return {
      kind: command ? "command" : "edit", from, title: words ? "May it do this?" : MAY[action] ?? "May it use “" + String(action).replace(/[_-]+/g, " ") + "”?",
      ...(command ? { command: clip(command, 4_000), ...(words ? { detail: words } : {}) } : { ...(detail ? { detail } : {}), ...(diff ? { diff } : {}) }),
      options: [
        { id: "once", label: "Yes", tone: "primary" },
        ...(save?.length ? [{ id: "always", label: "Always", tone: "plain" } as AskOption] : []),
        { id: "reject", label: "No", tone: "danger" },
      ],
      freeText: true, ...background,
    };
  }
  const f = field(w) ?? {};
  const title = String(f.description || f.title || w.raw.title || "A question");
  const yes: AskOption[] = [{ id: "yes", label: "Yes", tone: "primary" }, { id: "no", label: "No", tone: "plain" }];
  const options = f.type === "boolean" ? yes : (f.options ?? []).map((o: any, i: number) => ({ id: "o" + i, label: String(o.label ?? o.value), tone: "plain", ...(o.description ? { text: String(o.description) } : {}) }));
  return { kind: "question", from, title, options, freeText: true, ...background };
}

/** One of the answers by the words he wrote, or his own words. */
function meant(f: any, text: string): unknown {
  const options: any[] = f.options ?? [];
  const named = (words: string) => options.find((o) => String(o.label ?? o.value).toLowerCase() === words.trim().toLowerCase())?.value;
  if (f.type === "multiselect") return text.split(/,|\n/).map((t) => named(t) ?? t.trim()).filter(Boolean);
  if (f.type === "number" || f.type === "integer") {
    const n = Number(text.replace(",", "."));
    if (!Number.isFinite(n)) throw bad("This one needs a number.");
    return n;
  }
  if (f.type === "boolean") {
    const { says } = spoken(text);
    if (says === "unsure" || says === "other") throw bad("This one needs a yes or a no.");
    return says !== "no";
  }
  const hit = named(text);
  if (hit === undefined && options.length && f.custom === false) throw bad("Pick one of the answers.");
  return hit ?? text;
}

/** Takes his answer. What it returns goes to OpenCode; null while a form has more to ask. */
export function answered(w: Waiting, choice: string, text?: string): { where: string; body?: unknown; closes?: true } | null {
  const form = "/" + w.kind + "/" + encodeURIComponent(w.raw.id), at = form + "/reply";
  if (w.kind === "permission") {
    if (choice === "reply") return { where: at, body: { decision: "reject", message: toAgent(text ?? "", false) } };
    if (!["once", "always", "reject"].includes(choice)) throw bad("Unknown choice");
    return { where: at, body: { decision: choice, ...(choice === "reject" && text ? { message: toAgent(text, true) } : {}) } };
  }
  const f = field(w);
  if (!f) return { where: at, body: { answer: w.answers } };
  const option = /^o(\d+)$/.exec(choice);
  const picked = option ? f.options?.[Number(option[1])]?.value : undefined;
  if (choice !== "reply" && choice !== "yes" && choice !== "no" && picked === undefined) throw bad("Unknown choice");
  w.answers[f.key] = choice === "reply" ? (text === SKIPPED ? SKIPPED : meant(f, text ?? "")) : f.type === "boolean" ? choice === "yes" : f.type === "multiselect" ? [picked] : picked;
  if (field(w)) return null;
  // Closed with a word why, the work goes on without it. An answer he never gave would stand there as his.
  if (Object.values(w.answers).every((a) => a === SKIPPED)) return { where: form + "?message=" + encodeURIComponent(SKIPPED), closes: true };
  const answer = Object.entries(w.answers).flatMap(([key, a]) => {
    const type = a === SKIPPED ? w.raw.fields.find((x: any) => x.key === key)?.type : "";
    return type === "number" || type === "integer" || type === "boolean" ? [] : [[key, type === "multiselect" ? [a] : a]];
  });
  return { where: at, body: { answer: Object.fromEntries(answer) } };
}