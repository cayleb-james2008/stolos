// Words that were typed and not sent: kept in the browser, one run at a time, so a closed window does not lose them.
import assert from "node:assert/strict";
import { test } from "node:test";

const shelf = new Map<string, string>();
const store = { getItem: (k: string) => shelf.get(k) ?? null, setItem: (k: string, v: string) => void shelf.set(k, v) };
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true, writable: true });
/** The module as one more window loads it. */
const openWindow = (n: number): Promise<typeof import("../src/lib/drafts.ts")> => import("../src/lib/drafts.ts?window=" + n);
const words = (text: string) => ({ text, images: [] });

test("a window that is opened again has the words, and a sent message is gone there too", async () => {
  const first = await openWindow(1);
  first.setDraft("a", words("and the margins"));
  first.setDraft("b", words("with a header"));
  first.setDraft("b", first.NO_DRAFT);
  const again = await openWindow(2);
  assert.equal(again.draftOf("a").text, "and the margins");
  assert.equal(again.draftOf("b").text, "");
});

test("two windows do not write over each other's words", async () => {
  const [left, right] = [await openWindow(3), await openWindow(4)];
  left.setDraft("c", words("left"));
  right.setDraft("d", words("right"));
  left.setDraft("c", words("left, longer"));
  const later = await openWindow(5);
  assert.deepEqual([later.draftOf("c").text, later.draftOf("d").text], ["left, longer", "right"]);
});

test("what he had typed in a run that was removed elsewhere comes back in the next empty one", async () => {
  const here = await openWindow(8);
  here.setDraft("gone", words("half a thought"));
  assert.deepEqual([here.keepWords("gone"), here.keepWords("empty")], [true, false]);
  assert.equal(here.draftOf("gone").text, "");
  here.setDraft("busy", words("typed here"));
  here.takeWords("busy");
  assert.equal(here.draftOf("busy").text, "typed here", "never over what stands there");
  here.takeWords("next");
  here.takeWords("another");
  assert.deepEqual([here.draftOf("next").text, here.draftOf("another").text], ["half a thought", ""]);
  here.setDraft("next", here.NO_DRAFT);
  here.setDraft("busy", here.NO_DRAFT);
});

test("a store that is broken, full or not there costs nothing but the keeping", async () => {
  shelf.set("stolos.unsent", "{half");
  const broken = await openWindow(6);
  broken.setDraft("e", words("still typed"));
  assert.equal(broken.draftOf("e").text, "still typed");
  store.setItem = () => { throw new Error("full"); };
  broken.setDraft("e", words("still typed, and more"));
  assert.equal(broken.draftOf("e").text, "still typed, and more");
  Object.defineProperty(globalThis, "localStorage", { get() { throw new Error("private"); }, configurable: true });
  const shut = await openWindow(7);
  shut.setDraft("f", words("here"));
  assert.equal(shut.draftOf("f").text, "here");
});