// He clicks somewhere and talks, and his dictation program types where the cursor is. So after any press of the mouse
// his words go into the message box, or into the field that is open, and never press what he clicked. Settings takes
// none he did not click into place: its words go to the box behind it.
import { useEffect } from "react";
import { toMessageBox } from "../lib/hooks.ts";

const FIELD = "textarea, select, [contenteditable], input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=range], [type=file])";
/** What a press of Space or Enter would set off. */
const PRESSABLE = "input, textarea, select, button, a, summary, [contenteditable], [role=separator]";
/** With these he walks from button to button, and then presses them with Space and Enter. */
const WALKS = /^(Tab|Arrow|Home|End|Page)/;

/** The menus and dialogs that are open, the one on top first. */
const layers = () => [...document.querySelectorAll<HTMLElement>("dialog[open], :popover-open")].reverse().sort((a, b) => Number(b.matches(":popover-open")) - Number(a.matches(":popover-open")));

/** Where the cursor stood in a field when the keyboard left it. */
const stood = new WeakMap<Element, [number, number]>();
function onLeft(e: FocusEvent): void {
  const field = e.target as HTMLTextAreaElement | HTMLInputElement;
  if (field.matches?.(FIELD) && field.selectionStart != null) stood.set(field, [field.selectionStart, field.selectionEnd!]);
}

/** The box cannot have the cursor while a dialog lies over it, so what he says is put at the end of what stands there. */
function behind(text: string, less = 0): void {
  const box = document.querySelector<HTMLTextAreaElement>("textarea[aria-label=Message]");
  if (!box) return;
  box.setRangeText(text, Math.max(0, box.value.length - less), box.value.length, "end");
  stood.set(box, [box.value.length, box.value.length]);
  // As typed: the box hears of it and keeps it.
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

/** What he said while the cursor stood in another field, where it means nothing: it goes into the box, behind what is there. */
export function toBox(text: string): void {
  const box = document.querySelector<HTMLTextAreaElement>("textarea[aria-label=Message]");
  behind(box && /\S$/.test(box.value) ? " " + text : text);
}

/** A paste with no field to take it. */
function onPaste(e: ClipboardEvent): void {
  const on = e.target as Element;
  if (!layers()[0]?.hasAttribute("data-plain") || on.closest?.(FIELD)) return;
  e.preventDefault();
  behind(e.clipboardData?.getData("text/plain") ?? "");
}

function onKey(e: KeyboardEvent, clicked: boolean): void {
  const chord = e.ctrlKey || e.metaKey || e.altKey;
  const letter = e.key.length === 1 && (!chord || e.getModifierState("AltGraph"));
  const paste = (!e.altKey && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") || (e.shiftKey && e.key === "Insert");
  const enter = e.key === "Enter" && !chord;
  if (!letter && !paste && !enter && e.key !== "Backspace") return;
  const on = e.target as Element;
  if (on.closest(FIELD)) return;
  const open = layers();
  if (open[0]?.hasAttribute("data-plain")) {
    // By keyboard, Space and Enter press what he walked to.
    const presses = !clicked && (enter || e.key === " ") && Boolean(on.closest(PRESSABLE));
    if (presses || paste) return;
    // Nothing is sent from behind a dialog.
    if (letter || enter || e.key === "Backspace") e.preventDefault();
    if (letter) behind(e.key);
    else if (e.key === "Backspace") behind("", 1);
    return;
  }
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
  // The key that is down goes wherever the keyboard is put now.
  // The side of a narrow window lies over the chat and makes way too, but for the terminal: what he types there is a command.
  const field = open[0]?.querySelector<HTMLInputElement>(open[0].dataset.side === "right" ? "[data-words]" : FIELD);
  if (field) return field.focus();
  // A menu or a dialog with nothing to type into makes way for his words.
  for (const layer of open) layer instanceof HTMLDialogElement ? layer.close() : layer.hidePopover();
  toMessageBox();
}

/** A menu or dialog has gone, and the browser has given the keyboard back to what opened it. It belongs to the box. A field
 *  gets it back without a cursor: the keys arrive there and write nothing, until the cursor is put where it was. */
function onClosed(e: Event): void {
  if (e.type === "toggle" && ((e as ToggleEvent).newState !== "closed" || !(e.target as Element).matches("[popover]"))) return;
  const at = document.activeElement as HTMLTextAreaElement | null;
  if (at?.matches(FIELD)) {
    const cursor = getSelection();
    if (stood.has(at) && cursor?.anchorNode?.childNodes[cursor.anchorOffset] !== at) at.setSelectionRange(...stood.get(at)!);
  } else if (!layers().length) toMessageBox();
}

export function useWords(): void {
  useEffect(() => {
    /** The last thing he did was to press with the mouse. A finger on a phone raises no keyboard. */
    let clicked = false;
    const pointer = (e: PointerEvent) => void (clicked = e.pointerType === "mouse");
    const key = (e: KeyboardEvent) => (WALKS.test(e.key) ? void (clicked = false) : onKey(e, clicked));
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", key, true);
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("focusout", onLeft, true);
    document.addEventListener("toggle", onClosed, true);
    document.addEventListener("close", onClosed, true);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("focusout", onLeft, true);
      document.removeEventListener("toggle", onClosed, true);
      document.removeEventListener("close", onClosed, true);
    };
  }, []);
}
