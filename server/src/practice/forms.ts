// The smallest thing that can hold a lesson: a check, a skill, a small tool, a helper role, or a lesson line.
// A form lives in the project folder, so the app and its agent find it where they already look.
import fs from "node:fs";
import path from "node:path";
import type { Form, Rule } from "./types.ts";

/** Where a form lives and what it holds. */
export type FormSpec = { kind: Form; text: string; rule: string; path: string };

const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const ROOT = ".stolos";

export const isForm = (value: unknown): value is Form =>
  value === "lesson" || value === "check" || value === "skill" || value === "tool" || value === "role";

const clean = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The form of one rule, or null when it is a plain lesson line. */
export function formOf(rule: Pick<Rule, "id" | "text" | "form" | "formText">): FormSpec | null {
  const kind = rule.form;
  if (!kind || kind === "lesson" || !rule.formText || !SAFE_ID.test(rule.id)) return null;
  const text = clean(rule.formText);
  if (!text) return null;
  if (kind === "skill") return { kind, text: clean(rule.text), rule: clean(rule.text), path: ".fx/skills/stolos-" + rule.id + "/SKILL.md" };
  if (kind === "check") return { kind, text, rule: clean(rule.text), path: ROOT + "/checks/" + rule.id + ".sh" };
  if (kind === "tool") return { kind, text, rule: clean(rule.text), path: ROOT + "/tools/" + rule.id + ".sh" };
  return { kind, text, rule: clean(rule.text), path: ROOT + "/roles/" + rule.id + ".md" };
}

function body(spec: FormSpec): string {
  if (spec.kind === "skill") {
    const name = "stolos-" + path.basename(path.dirname(spec.path)).replace(/^stolos-/, "");
    return `---\nname: ${name}\ndescription: ${JSON.stringify(spec.rule.slice(0, 180))}\n---\n\n${spec.text}\n`;
  }
  if (spec.kind === "role") return `# Helper role\n\n${spec.text}\n\n_From a lesson proved in this project: ${spec.rule}_\n`;
  const comment = spec.rule.replace(/[\r\n]+/g, " ");
  if (spec.kind === "check") return `#!/bin/sh\n# Check from a lesson proved in this project: ${comment}\nset -e\n${spec.text}\n`;
  return `#!/bin/sh\n# Tool from a lesson proved in this project: ${comment}\n${spec.text}\n`;
}

/** Writes the form into a project folder. Returns its relative path, or null when nothing was written. */
export function writeForm(project: string, rule: Pick<Rule, "id" | "text" | "form" | "formText">): string | null {
  const spec = formOf(rule);
  if (!spec) return null;
  const file = path.join(project, spec.path);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body(spec), { mode: 0o644 });
  if (spec.path.endsWith(".sh")) fs.chmodSync(file, 0o755);
  return spec.path;
}

/** Takes the form away from a project folder. Never touches anything outside the form's own place. */
export function removeForm(project: string, rule: Pick<Rule, "id" | "text" | "form" | "formText" | "formPath">): void {
  if (!SAFE_ID.test(rule.id)) return;
  const spec = formOf(rule);
  const rel = rule.formPath ?? spec?.path;
  if (!rel) return;
  if (spec?.kind === "skill") {
    const dir = path.join(project, path.dirname(rel));
    if (path.basename(dir) === "stolos-" + rule.id) fs.rmSync(dir, { recursive: true, force: true });
    return;
  }
  if (!rel.startsWith(ROOT + "/")) return;
  fs.rmSync(path.join(project, rel), { force: true });
}

/** One line that stands for the form in a fitting message: what the agent would be handed when the form fits. */
export function formNote(form: { kind: Form; text: string; path: string }): string {
  return `[Stolos, not the user] A ${form.kind} in this project fits this message: ${clean(form.text)} (at ${form.path}). Use it; it is not a lesson line in every message.`;
}

/** How many lines of the agent's message a set of rules takes: only plain lesson lines are sent. */
export const lessonLines = (rules: Pick<Rule, "form">[]): number => rules.filter((r) => !r.form || r.form === "lesson").length;
