import type { Engine } from "../src/engine.ts";

/** Create a session in Ask mode for tests that exercise card prompts and turn grants. */
export async function createAskSession(engine: Engine, projectId: string) {
  const created = await engine.createSession(projectId);
  await engine.setConfig(created.session.id, "mode", "ask");
  return created;
}
