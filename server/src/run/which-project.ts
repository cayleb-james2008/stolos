// Which of his projects his words mean: exact whole-word -> voice alias -> strict Levenshtein/trigram/phonetic match.
import { loadVoiceAliases, matchProjectFuzzy, type KnownProject } from "../intake/voice-aliases.ts";

export type { KnownProject };

export function whichProject(
  text: string,
  known: KnownProject[],
  opts?: { vault?: string | null; aliases?: Record<string, string> },
): KnownProject | null {
  if (!text || !text.trim()) return null;
  const aliases = opts?.aliases ?? loadVoiceAliases(opts?.vault);
  return matchProjectFuzzy(text, known, aliases)?.project ?? null;
}
