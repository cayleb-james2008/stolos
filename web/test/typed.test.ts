// What a program types arrives whole: these are the keys Chromium was seen to get from wtype, which his dictation uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lostLetter, type Key } from "../src/lib/typed.ts";

const key = (type: string, letter: string, code: string, keyCode: number, more: Partial<Key> = {}): Key => ({ type, key: letter, code, keyCode, ctrlKey: false, altKey: false, metaKey: false, ...more });

test("a letter on the place of a key that does something is written", () => {
  assert.equal(lostLetter(key("keyup", "F", "Escape", 79), false), "F", "the first one: only its way up is heard");
  assert.equal(lostLetter(key("keydown", ",", "Backspace", 8), false), ",");
  assert.equal(lostLetter(key("keydown", ";", "ControlLeft", 17), false), ";");
  assert.equal(lostLetter(key("keydown", "?", "Tab", 9), false), "?");
  assert.equal(lostLetter(key("keydown", "-", "NumLock", 144), false), "-");
});

test("the twenty-ninth sign lies on Ctrl, the fifty-sixth on Alt: each is written all the same", () => {
  assert.equal(lostLetter(key("keydown", ",", "ControlLeft", 17, { ctrlKey: true }), false), ",");
  assert.equal(lostLetter(key("keydown", ";", "AltLeft", 18, { altKey: true }), false), ";");
  assert.equal(lostLetter(key("keydown", "c", "KeyC", 67, { ctrlKey: true }), false), null, "Ctrl+C is his");
  assert.equal(lostLetter(key("keydown", "Control", "ControlLeft", 17, { ctrlKey: true }), false), null, "and so is Ctrl itself");
});

test("what the browser writes itself is not written twice", () => {
  assert.equal(lostLetter(key("keydown", "p", "Backspace", 80), false), null);
  assert.equal(lostLetter(key("keyup", "p", "Backspace", 80), true), null);
  assert.equal(lostLetter(key("keydown", "o", "Escape", 79), false), null);
  assert.equal(lostLetter(key("keyup", "o", "Escape", 79), true), null);
});

test("his own keyboard is left alone", () => {
  for (const [letter, code, n] of [["Escape", "Escape", 27], ["Backspace", "Backspace", 8], ["Tab", "Tab", 9], ["Enter", "Enter", 13], ["Shift", "ShiftLeft", 16], ["ArrowUp", "ArrowUp", 38], ["F5", "F5", 116]] as const)
    for (const type of ["keydown", "keyup"]) assert.equal(lostLetter(key(type, letter, code, n), false), null, letter);
  assert.equal(lostLetter(key("keydown", "a", "KeyA", 65), false), null);
  assert.equal(lostLetter(key("keyup", "k", "KeyK", 75), false), null, "a key let go here that was pressed in another window");
  assert.equal(lostLetter(key("keydown", "1", "Numpad1", 97), false), null);
});
