// What goes to the engine with one message of his.
import { preloadPromptFiles } from "../preload.ts";
import type { PromptImage, SessionRec } from "../types.ts";
import type { Agent } from "./agent.ts";
import { alongWith } from "./heard.ts";
import { learnedPart, REMINDER } from "./prompt.ts";
import type { Shared } from "./shared.ts";
import type { Block } from "./turn.ts";

/** The reminder and the rules as they are now, so a forgotten one is gone at once. A practice run gets exactly the
 *  rules being tried; a coach or a judge gets neither. */
function beside(shared: Shared, { projectId, practice }: SessionRec, message: string): string[] {
  if (practice?.bare) return [];
  const rules = learnedPart(practice ? practice.rules : shared.learned.textFor(projectId));
  return [...(message ? [REMINDER] : []), ...(rules ? [rules] : [])];
}

/** `unheard`: what he said before and no engine is known to have. A story, when one is told, only sums that up. */
export function messageBlocks(shared: Shared, agent: Agent, rec: SessionRec, message: string, images: PromptImage[], unheard: string[]): Block[] {
  const files = message ? preloadPromptFiles(agent.project().path, message) : null;
  const texts = [agent.story(false), alongWith(unheard), message && agent.typed(message), files, ...beside(shared, rec, message)];
  return [
    ...texts.filter((text): text is string => Boolean(text)).map((text) => ({ type: "text", text })),
    ...images.map((image) => ({ type: "image", data: image.data, mimeType: image.mimeType })),
  ];
}
