import type { Note, NoteInput } from "../shared/types.ts";

export const notes: Note[] = [];

export function createNote(input: NoteInput): Note {
  const note: Note = { id: notes.length + 1, title: input.title, archived: false };
  notes.push(note);
  return note;
}

export function resetNotes(): void {
  notes.length = 0;
}
