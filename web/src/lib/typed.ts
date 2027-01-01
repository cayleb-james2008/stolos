// Dictation types for him as a program does, on a keyboard it makes up for each text: the first sign it needs lies where
// Escape is, the fourteenth where Backspace is, the twenty-ninth where Ctrl is. Chromium goes by the place for some of these.
// It leaves the first letter out, and a comma takes the letter before it away. What was meant is in the event all the same,
// so it is written here.

/** Keys that do something instead of writing, by the number the browser gives them. */
const DOES = new Set([8, 9, 13, 16, 17, 18, 19, 20, 27, 33, 34, 35, 36, 37, 38, 39, 40, 45, 46, 91, 92, 93, 144, 145]);
const does = (code: number): boolean => DOES.has(code) || (code >= 112 && code <= 135);
/** The same keys by their place. */
const PLACES = /^(Escape|Backspace|Tab|Enter|CapsLock|NumLock|ScrollLock|Pause|Insert|Delete|Home|End|ContextMenu|(Shift|Control|Alt|Meta)(Left|Right)|Page(Up|Down)|Arrow\w+|F\d+)$/;

export type Key = { type: string; key: string; code: string; keyCode: number; ctrlKey: boolean; altKey: boolean; metaKey: boolean };

/** What a key was meant to write and did not. No real keyboard has a letter on Escape. `down`: it was seen going down. */
export function lostLetter(e: Key, down: boolean): string | null {
  // A sign that lies on Ctrl says itself that Ctrl is held.
  const held = (flag: boolean, name: string) => flag && !e.code.startsWith(name);
  if ([...e.key].length !== 1 || held(e.ctrlKey, "Control") || held(e.altKey, "Alt") || held(e.metaKey, "Meta")) return null;
  if (e.type === "keydown") return does(e.keyCode) ? e.key : null;
  return !down && PLACES.test(e.code) ? e.key : null;
}

const writes = (el: Element | null): boolean => el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement || (el instanceof HTMLElement && el.isContentEditable);

/** For the whole page, before anything else hears of the key. */
export function keepLetters(): void {
  const down = new Set<string>();
  const hear = (e: KeyboardEvent) => {
    const letter = e.isComposing ? null : lostLetter(e, down.has(e.code));
    if (e.type === "keydown") down.add(e.code);
    else down.delete(e.code);
    if (letter === null || !writes(document.activeElement)) return;
    e.preventDefault();
    // As if typed: the field's own undo and everyone who listens to it know of it.
    document.execCommand("insertText", false, letter);
  };
  window.addEventListener("keydown", hear, true);
  window.addEventListener("keyup", hear, true);
}
