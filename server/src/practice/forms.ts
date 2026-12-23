// The smallest thing that can hold a lesson: a check, a skill, a small tool, a helper role, or a lesson line.
// A form lives in the project folder, so the app and its agent find it where they already look.
import fs from "node:fs";
import path from "node:path";
import type { Form, Rule } from "./types.ts";

/** Where a form lives and what it holds. */
export type FormSpec = { kind: Form; text: string; rule: string; path: string };

const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const ROOT = ".stolos";
/** A shell command for a check or tool: one plain line, no chaining, redirection or substitution. */
const SAFE_COMMAND = /^[A-Za-z0-9_.,:=+\-/ '"@%~]+$/;

export const isForm = (value: unknown): value is Form =>
  value === "lesson" || value === "check" || value === "skill" || value === "tool" || value === "role";

const clean = (text: string): string => text.replace(/\s+/g, " ").trim();

/** One plain shell command, or null when it is not safe to keep and run as a check or tool. */
export function safeCommand(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= 240 && SAFE_COMMAND.test(text) ? text : null;
}

/** The fixed place of a form in a project, from its kind and id alone. */
function safePath(rule: Pick<Rule, "id" | "form">): string | null {
  if (!rule.form || rule.form === "lesson" || !SAFE_ID.test(rule.id)) return null;
  if (rule.form === "skill") return ".fx/skills/stolos-" + rule.id + "/SKILL.md";
  if (rule.form === "check") return ROOT + "/checks/" + rule.id + ".sh";
  if (rule.form === "tool") return ROOT + "/tools/" + rule.id + ".sh";
  return ROOT + "/roles/" + rule.id + ".md";
}

/** The form of one rule, or null when it is a plain lesson line. */
export function formOf(rule: Pick<Rule, "id" | "text" | "form" | "formText">): FormSpec | null {
  const kind = rule.form;
  const where = safePath({ id: rule.id, form: kind });
  if (!kind || kind === "lesson" || !where || !rule.formText) return null;
  const ruleText = clean(rule.text);
  if (kind === "skill") return { kind, text: ruleText, rule: ruleText, path: where };
  if (kind === "role") {
    const text = clean(rule.formText);
    return text ? { kind, text, rule: ruleText, path: where } : null;
  }
  const text = safeCommand(rule.formText);
  return text ? { kind, text, rule: ruleText, path: where } : null;
}

function body(spec: FormSpec, id: string): string {
  if (spec.kind === "skill") {
    return `---\nname: stolos-${id}\ndescription: ${JSON.stringify(spec.rule.slice(0, 180))}\n---\n\n${spec.text}\n`;
  }
  if (spec.kind === "role") return `# Helper role\n\n${spec.text}\n\n_From a lesson proved in this project: ${spec.rule}_\n`;
  const comment = spec.rule.replace(/[\r\n]+/g, " ");
  if (spec.kind === "check") return `#!/bin/sh\n# Check from a lesson proved in this project: ${comment}\nset -e\n${spec.text}\n`;
  return `#!/bin/sh\n# Tool from a lesson proved in this project: ${comment}\n${spec.text}\n`;
}

/** True when `inner` is the project folder or inside it, after links are resolved. */
function inside(root: string, inner: string): boolean {
  return inner === root || inner.startsWith(root + path.sep);
}

/** Writes the form into a project folder. Returns its relative path, or null when nothing was written. */
export function writeForm(project: string, rule: Pick<Rule, "id" | "text" | "form" | "formText">): string | null {
  const spec = formOf(rule);
  if (!spec) return null;
  let root: string;
  try {
    root = fs.realpathSync(project);
  } catch {
    return null;
  }
  const dir = path.dirname(path.join(root, spec.path));
  fs.mkdirSync(dir, { recursive: true });
  // A link inside the project must not lead the write out of it.
  if (!inside(root, fs.realpathSync(dir))) return null;
  const file = path.join(root, spec.path);
  if (fs.existsSync(file) && !fs.lstatSync(file).isFile()) return null;
  if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) return null;
  fs.writeFileSync(file, body(spec, rule.id), { mode: 0o644 });
  if (spec.path.endsWith(".sh")) fs.chmodSync(file, 0o755);
  return spec.path;
}

/** Writes the form only when its place is missing. */
export function ensureForm(project: string, rule: Pick<Rule, "id" | "text" | "form" | "formText">): string | null {
  const spec = formOf(rule);
  if (!spec) return null;
  if (fs.existsSync(path.join(project, spec.path))) return spec.path;
  return writeForm(project, rule);
}

/** Takes the form away from a project folder. Uses the fixed place from the rule's kind and id only. */
export function removeForm(project: string, rule: Pick<Rule, "id" | "form" | "formPath">): void {
  const rel = safePath(rule);
  if (!rel) return;
  let root: string;
  try {
    root = fs.realpathSync(project);
  } catch {
    return;
  }
  const target = rule.form === "skill" ? path.join(root, ".fx/skills", "stolos-" + rule.id) : path.join(root, rel);
  try {
    if (!fs.existsSync(target)) return;
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) return;
    if (!inside(root, fs.realpathSync(path.dirname(target)))) return;
    if (rule.form === "skill" && stat.isDirectory() && path.basename(target) === "stolos-" + rule.id) fs.rmSync(target, { recursive: true, force: true });
    else if (stat.isFile()) fs.rmSync(target, { force: true });
  } catch {
    // nothing to take away
  }
}

/** One line that stands for the form in a fitting message: what the agent would be handed when the form fits. */
export function formNote(form: { kind: Form; text: string; path: string }): string {
  return `[Stolos, not the user] A ${form.kind} in this project fits this message: ${clean(form.text)} (at ${form.path}). Use it; it is not a lesson line in every message.`;
}

/** How many lines of the agent's message a set of rules takes: only plain lesson lines are sent. */
export const lessonLines = (rules: Pick<Rule, "form">[]): number => rules.filter((r) => !r.form || r.form === "lesson").length;
