import type { Note } from "../shared/types.ts";

export type Transport = (method: string, path: string, body?: unknown) => Promise<unknown>;

export function createNote(transport: Transport, title: string): Promise<Note> {
  return transport("POST", "/api/notes", { title }) as Promise<Note>;
}
