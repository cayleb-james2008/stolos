// What goes to the engine with one message of his: Intake Classifier + Task Spec + Zero-FP Skill/Picker Routing.
import path from "node:path";
import { commandFile } from "../commands.ts";
import { preloadPromptFiles } from "../preload.ts";
import type { PromptImage, SessionRec } from "../types.ts";
import type { Agent } from "./agent.ts";
import { alongWith } from "./heard.ts";
import { splitRequest } from "./crew.ts";
import { takeCompacted } from "./session.ts";
import { asksAboutProject, learnedPart, LOOK_FIRST, REMINDER } from "./prompt.ts";
import type { Shared } from "./shared.ts";
import { autoSkillNote, skillAccess } from "./skills.ts";
import { pickerNote } from "../picker.ts";
import { pickForMessage } from "../picker-sources.ts";
import { logOffered } from "../picker-log.ts";
import { hostOf, keptForSession } from "../picker-search.ts";
import type { Block } from "./turn.ts";
import { ensureForm, formNote } from "../practice/forms.ts";
import { classifyIntent } from "../intake/classifier.ts";
import { formatIntakeSpec, synthesizeSpec } from "../intake/spec.ts";
import { loadVoiceAliases, normalizeVoiceText } from "../intake/voice-aliases.ts";
import { continuityBlock } from "./handover.ts";
import { hasWrapUpInLog, isWrapUpIntent } from "./wrap-up.ts";

type Order = { name: string; where: string };

/** A message that begins with `/NAME` of a skill or a command starts an order that stays in force. */
function orderIn(text: string, skills: Map<string, string>): Order | null {
  const match = /^\/([\w-]+)(?=$|\s|[,.:;!?](?:\s|$))/.exec(text.trim());
  if (!match) return null;
  const name = match[1]!;
  const skill = skills.get(name);
  if (skill) return { name, where: path.join(skill, "SKILL.md") };
  const file = commandFile(name);
  return file ? { name, where: file } : null;
}

/** Plain words that end the order: "normal mode", or "stop NAME" for the order it names. */
function ends(text: string, name: string): boolean {
  const clean = text.trim().replace(/[.!?]+$/, "").toLowerCase();
  const say = `(?:normal mode|stop ${name.toLowerCase().replace(/[^\w-]/g, "\\$&")})`;
  return new RegExp(`^(?:(?:ok|okay|please)[,\\s]+)?${say}(?:[,\\s]+(?:now|please))?$`).test(clean);
}

/** One line for each later message while an order from an earlier message holds: its name and where its text is. */
function orderLine(shared: Shared, rec: SessionRec, project: string, message: string): string | null {
  if (rec.practice) return null;
  let log: { type: string; data: Record<string, unknown> }[] = [];
  try {
    log = shared.events.eventsFor(rec.id);
  } catch {
    log = [];
  }
  const seen = log.filter((e) => e.type === "user.message" || e.type === "turn.steered");
  const current = message.trim();
  for (let i = seen.length - 1; i >= 0; i--) {
    if (seen[i]!.type === "user.message" && String(seen[i]!.data.text ?? "").trim() === current) {
      seen.splice(i, 1);
      break;
    }
  }
  const skills = skillAccess(project).names;
  let order: Order | null = null;
  for (const text of [...seen.map((e) => String(e.data.text ?? "")), current]) {
    const start = orderIn(text, skills);
    if (start) order = start;
    else if (order && ends(text, order.name)) order = null;
  }
  if (!order || orderIn(current, skills)) return null;
  return `[Stolos, not the user] The user's order /${order.name} still holds for this run. Its text is at ${order.where}. Read it again if it is not in your memory.`;
}

/** Context lines beside a user message: zero-FP fast path for trivial asks, Task Spec for Pro-Output asks. */
export async function beside(shared: Shared, agent: Agent, rec: SessionRec, message: string, turnId = ""): Promise<string[]> {
  const { id, projectId, practice } = rec;
  if (practice?.bare) return [];
  const learned = shared.learned;
  const sent = practice ? null : learned.forMessage(projectId, { connection: rec.connection, model: rec.model, effort: rec.effort });
  const rules = learnedPart(sent ? sent.map((r) => r.text) : practice!.rules);
  if (sent && message) learned.recordUse(id, sent.map((r) => r.id));
  const project = agent.project();
  if (!practice && typeof learned.rules === "function") {
    for (const rule of learned.rules()) {
      if (rule.projectId !== null && rule.projectId !== projectId) continue;
      if (rule.form && rule.form !== "lesson") ensureForm(project.path, rule);
    }
  }

  const store = shared.store as Shared["store"] | undefined;
  const intakeEnabled = store?.state?.settings?.intake !== false;
  const cls = message && !practice ? classifyIntent(message) : null;
  const hookIntake =
    message && !practice && shared.hooks?.resolveIntake
      ? await shared.hooks.resolveIntake({ sessionId: id, turnId, project: project.path, prompt: message, rec }).catch(() => null)
      : null;
  const skipSkills = Boolean(hookIntake?.skipSkills ?? cls?.skipSkills);
  const skipMemory = Boolean(hookIntake?.skipMemory ?? cls?.skipMemory);
  const vault = store?.getVaultPath?.() ?? null;
  const queryPrompt = hookIntake?.normalizedPrompt || (message && !skipSkills ? normalizeVoiceText(message, loadVoiceAliases(vault)) : message);

  let specBlock = "";
  if (message && !practice && intakeEnabled && (hookIntake?.spec || cls?.needsSpec)) {
    const spec = hookIntake?.spec ?? synthesizeSpec(message, project.path, cls!);
    specBlock = formatIntakeSpec(spec);
    try {
      shared.events?.emit?.(id, "intake.spec", { turnId, ...spec, spec });
    } catch {
      // event emission is best-effort
    }
  }

  const order = orderLine(shared, rec, project.path, message);
  const [note, memoryCtx] = await Promise.all([
    message && !practice && !skipSkills
      ? autoSkillNote({ prompt: queryPrompt, sessionId: id, project: project.path, boxed: agent.boxed, reads: agent.box().reads ?? [] })
      : Promise.resolve(""),
    message && !practice && !skipMemory && shared.hooks?.resolveMemory
      ? shared.hooks.resolveMemory({ sessionId: id, turnId, project: project.path, prompt: queryPrompt, rec }).catch(() => null)
      : Promise.resolve(null),
  ]);
  const memoryBlocks = memoryCtx?.extraBlocks?.filter(Boolean) ?? [];

  let picked = "";
  if (message && !practice && !skipSkills) {
    try {
      const servers = shared.servers?.cached?.() ?? [];
      const offered = pickForMessage(queryPrompt, {
        project: project.path,
        vault: store?.getVaultPath?.() ?? null,
        learned: shared.learned?.textFor?.(projectId) ?? [],
        store,
        projectId,
        excludeSessionId: id,
        servers,
      });
      picked = pickerNote(offered);
      if (store?.dir) logOffered(store.dir, { sessionId: id, turnId, projectId, message, offered });
    } catch {
      picked = "";
    }
  }

  let sessionEvents: ReturnType<Shared["events"]["eventsFor"]> = [];
  try { sessionEvents = shared.events?.eventsFor?.(id) ?? []; } catch { sessionEvents = []; }

  let kept = "";
  if (message && !practice && takeCompacted(id)) {
    try {
      const continuity = continuityBlock(sessionEvents);
      const pickedBack = keptForSession(sessionEvents, hostOf(shared, projectId, project.path, id, turnId));
      kept = [continuity, pickedBack].filter(Boolean).join("\n\n");
    } catch {
      kept = "";
    }
  }

  const look = message && !practice && asksAboutProject(message) ? LOOK_FIRST : "";
  const modelKey = rec.connection && rec.model ? rec.connection + "/" + rec.model : undefined;
  const wrapped = isWrapUpIntent(message) || hasWrapUpInLog(sessionEvents);
  const split = message && !practice && !wrapped ? splitRequest(message, shared.store?.dir ?? "", modelKey) : "";
  const reminder = [REMINDER, look, picked].filter(Boolean).join("\n");
  const form = practice?.form ? formNote(practice.form) : "";
  return [
    ...(message ? [reminder] : []),
    ...(specBlock ? [specBlock] : []),
    ...memoryBlocks,
    ...(kept ? [kept] : []),
    ...(rules ? [rules] : []),
    ...(form ? [form] : []),
    ...(order ? [order] : []),
    ...(note ? [note] : []),
    ...(split ? [split] : []),
  ];
}

/** `unheard`: what he said before and no engine is known to have. A story, when one is told, only sums that up. */
export async function messageBlocks(shared: Shared, agent: Agent, rec: SessionRec, message: string, images: PromptImage[], unheard: string[], turnId = ""): Promise<Block[]> {
  const files = message ? preloadPromptFiles(agent.project().path, message) : null;
  const texts = [agent.story(false, turnId), alongWith(unheard), message && agent.typed(message), files, ...(await beside(shared, agent, rec, message, turnId))];
  return [
    ...texts.filter((text): text is string => Boolean(text)).map((text) => ({ type: "text", text })),
    ...images.map((image) => ({ type: "image", data: image.data, mimeType: image.mimeType })),
  ];
}
