// What goes to the engine with one message of his.
import { preloadPromptFiles } from "../preload.ts";
import type { PromptImage, SessionRec } from "../types.ts";
import type { Agent } from "./agent.ts";
import { alongWith } from "./heard.ts";
import { learnedPart, REMINDER } from "./prompt.ts";
import type { Shared } from "./shared.ts";
import { autoSkillNote } from "./skills.ts";
import type { Block } from "./turn.ts";

/** The reminder, the rules as they are now, so a forgotten one is gone at once, and Fleet's note on the skills that
 *  fit. A practice run gets exactly the rules being tried and no skills; a coach or a judge gets neither. */
export async function beside(shared: Shared, agent: Agent, { id, projectId, practice }: SessionRec, message: string): Promise<string[]> {
  if (practice?.bare) return [];
  const rules = learnedPart(practice ? practice.rules : shared.learned.textFor(projectId));
  const project = agent.project();
  const note = message && !practice ? await autoSkillNote({ prompt: message, sessionId: id, project: project.path, boxed: agent.boxed, reads: agent.box().reads ?? [] }) : "";
  return [...(message ? [REMINDER] : []), ...(rules ? [rules] : []), ...(note ? [note] : [])];
}

/** `unheard`: what he said before and no engine is known to have. A story, when one is told, only sums that up. */
export async function messageBlocks(shared: Shared, agent: Agent, rec: SessionRec, message: string, images: PromptImage[], unheard: string[]): Promise<Block[]> {
  const files = message ? preloadPromptFiles(agent.project().path, message) : null;
  const texts = [agent.story(false), alongWith(unheard), message && agent.typed(message), files, ...(await beside(shared, agent, rec, message))];
  return [
    ...texts.filter((text): text is string => Boolean(text)).map((text) => ({ type: "text", text })),
    ...images.map((image) => ({ type: "image", data: image.data, mimeType: image.mimeType })),
  ];
}
