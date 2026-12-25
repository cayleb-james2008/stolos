// Deduplication, project-proof tracking, and promotion helpers for Learned rules.
import { formOf } from "./forms.ts";
import { START_WEIGHT } from "./odds.ts";
import { mergeText, sameThing } from "./same.ts";
import type { Proved, Rule } from "./types.ts";

/** Every project where a rule was proved, with the one that came to this store when an old rule holds none yet. */
export function provedOf(rule: Rule, other?: Rule): Proved[] {
  const list = [...(rule.provedIn ?? [])];
  if (!list.length && rule.from?.projectId) {
    const name = other?.provedIn?.find((p) => p.projectId === rule.from.projectId)?.name ?? "an earlier project";
    list.push({ projectId: rule.from.projectId, name });
  }
  return list;
}

export function mergeProved(a: Rule, b: Rule): Proved[] {
  const out = provedOf(a, b);
  for (const p of provedOf(b, a)) if (!out.some((x) => x.projectId === p.projectId)) out.push(p);
  return out;
}

/** Another kept lesson on the same thing in the same place, if there is one. */
export function findSibling(rules: Rule[], rule: Pick<Rule, "text" | "projectId">): Rule | undefined {
  return rules.find((r) => r.projectId === rule.projectId && sameThing(r.text, rule.text));
}

/** The same lesson proved on real jobs in another project. */
export function findOtherProject(rules: Rule[], rule: Pick<Rule, "text" | "projectId">): Rule | undefined {
  return rules.find((r) => r.projectId !== rule.projectId && sameThing(r.text, rule.text));
}

/** The merged lesson is proved again now: it is trusted on the model that proved it, with that model's score. */
export function applyModelProof(target: Rule, rule: Rule): void {
  if (!rule.model) return;
  const changed = target.model !== rule.model || (target.connection ?? undefined) !== (rule.connection ?? undefined);
  target.model = rule.model;
  if (rule.connection) target.connection = rule.connection;
  else delete target.connection;
  if (changed) target.right = rule.right;
  delete target.staleFor;
  target.weight = Math.max(target.weight ?? START_WEIGHT, rule.weight ?? START_WEIGHT);
  target.usedAt = rule.usedAt ?? rule.at;
}

/** Merge a newly proved rule from another project into the existing one, promoting it everywhere. */
export function promoteToGeneral(other: Rule, rule: Rule): void {
  const provedIn = mergeProved(other, rule);
  other.text = mergeText(other.text, rule.text);
  other.projectId = null;
  other.provedIn = provedIn;
  delete other.everywhere;
  if (rule.form && rule.form !== "lesson") {
    other.form = rule.form;
    other.formText = rule.formText;
    other.formPath = formOf(other)?.path;
  }
  applyModelProof(other, rule);
}
