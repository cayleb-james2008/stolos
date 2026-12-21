import type { Note, NoteInput } from "../shared/types.ts";
import { notes, createNote } from "./store.ts";

export function createNoteRoute(body: NoteInput): Note {
  return createNote({ title: String(body.title || "").trim() });
}

export function listNotesRoute(): Note[] {
  return notes;
}
