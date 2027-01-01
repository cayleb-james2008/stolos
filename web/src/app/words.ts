// He clicks somewhere and talks, and his dictation program types where the cursor is. So after any press of the mouse
// his words go into the message box, or into the field that is open, and never press what he clicked.
import { useEffect } from "react";
import { toMessageBox } from "../lib/hooks.ts";

const FIELD = "textarea, select, [contenteditable], input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=range], [type=file])";
/** What a press of Space or Enter would set off. */
const PRESSABLE = "input, textarea, select, button, a, summary, [contenteditable], [role=separator]";
/** With these he walks from button to button, and then presses them with Space and Enter. */
const WALKS = /^(Tab|Arrow|Home|End|Page)/;

/** The menus and dialogs that are open, the one on top first. */
const layers = () => [...document.querySelectorAll<HTMLElement>("dialog[open], :popover-open")].reverse().sort((a, b) => Number(b.matches(":popover-open")) - Number(a.matches(":popover-open")));

function onKey(e: KeyboardEvent, clicked: boolean): void {
  const chord = e.ctrlKey || e.metaKey || e.altKey;
  const letter = e.key.length === 1 && (!chord || e.getModifierState("AltGraph"));
  const paste = (!e.altKey && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") || (e.shiftKey && e.key === "Insert");
  const enter = e.key === "Enter" && !chord;
  if (!letter && !paste && !enter && e.key !== "Backspace") return;
  const on = e.target as Element;
  if (on.closest(FIELD)) return;
  const open = layers();
  // By keyboard he presses what he walked to; only a letter or a paste over nothing in particular is for the box.
  if (!clicked) {
    if ((letter && e.key !== " ") || paste) if (!open.length && !on.closest(PRESSABLE)) toMessageBox();
    return;
  }
  if (enter) {
    e.preventDefault();
    if (!open.length) toMessageBox();
    return;
  }
  // Settings takes no words he did not click into place: dictation must not land in a key box.
  if (open[0]?.hasAttribute("data-plain")) return;
  // The key that is down goes wherever the keyboard is put now.
  const field = open[0]?.querySelector<HTMLInputElement>(FIELD);
  if (field) return field.focus();
  // A menu or a dialog with nothing to type into makes way for his words.
  for (const layer of open) layer instanceof HTMLDialogElement ? layer.close() : layer.hidePopover();
  toMessageBox();
}

/** A menu or dialog has gone, and the browser has given the keyboard back to what opened it. It belongs to the box. */
function onClosed(e: Event): void {
  if (e.type === "toggle" && ((e as ToggleEvent).newState !== "closed" || !(e.target as Element).matches("[popover]"))) return;
  if (!layers().length && !document.activeElement?.matches(FIELD)) toMessageBox();
}

export function useWords(): void {
  useEffect(() => {
    /** The last thing he did was to press with the mouse. A finger on a phone raises no keyboard. */
    let clicked = false;
    const pointer = (e: PointerEvent) => void (clicked = e.pointerType === "mouse");
    const key = (e: KeyboardEvent) => (WALKS.test(e.key) ? void (clicked = false) : onKey(e, clicked));
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", key, true);
    document.addEventListener("toggle", onClosed, true);
    document.addEventListener("close", onClosed, true);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("toggle", onClosed, true);
      document.removeEventListener("close", onClosed, true);
    };
  }, []);
}
