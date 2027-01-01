// "Ask first" in a chat of OpenCode: two rules of that one chat. All else there goes by the rules he has in OpenCode.
type Rule = { action: string; resource: string; effect: string };

const ASKS: Rule[] = ["shell", "edit"].map((action) => ({ action, resource: "*", effect: "ask" }));
const ours = (rule: Rule): boolean => ASKS.some((a) => a.action === rule.action && a.resource === rule.resource && a.effect === rule.effect);

export const asksFirst = (rules: unknown): boolean => Array.isArray(rules) && ASKS.every((a) => rules.some((r) => r?.action === a.action && r?.resource === a.resource && r?.effect === a.effect));

/** The last rule that fits decides there, so what the chat was forbidden before stays behind these. */
export function withMode(rules: unknown, ask: boolean): Rule[] | null {
  const others: Rule[] = (Array.isArray(rules) ? rules : []).filter((r) => r && !ours(r));
  const now = ask ? [...others.filter((r) => r.effect !== "deny"), ...ASKS, ...others.filter((r) => r.effect === "deny")] : others;
  return now.length ? now : null;
}
