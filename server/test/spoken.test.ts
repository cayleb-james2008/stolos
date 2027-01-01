// A yes he says is a yes, a no is a no, and what leaves a doubt is neither.
import test from "node:test";
import assert from "node:assert/strict";
import { meant, spoken } from "../../opencode/gui/spoken.ts";

const all = (says: string, list: string[]) => {
  for (const text of list) assert.equal(spoken(text).says, says, text);
};

test("every way he says yes is one, and nothing else", () => {
  all("yes", [
    "yes go ahead, that is fine with me", "yeah go ahead, do it", "yes", "Yes.", "yeah", "yep", "sure", "sure thing", "ok", "Okay!", "alright", "go for it", "Yeah, whatever.", "yes please", "please do", "do it", "just do it", "bro just do it",
    "that's fine", "That’s fine by me", "sounds good", "looks good to me", "no problem", "no worries, go ahead", "why not?", "I don't mind", "of course", "yes yes yes", "okay so go ahead", "yes you can run that", "fuck it, do it", "hell yeah",
    "yes, just this once", "yes but only this time", "I'm okay with that", "yeah that's totally fine", "allow it", "approved", "yes, run it", "yes run that command please", "go", "all good, thanks", "y", "you have my permission", "yeah I think that's fine",
  ]);
  for (const text of ["yes", "yeah go ahead, do it"]) assert.equal(spoken(text).more, undefined);
});

test("always, no, and no with a reason", () => {
  all("always", ["always", "yes, always", "always allow this", "yes and don't ask me again", "stop asking", "yes to all of them", "you don't have to ask me every time"]);
  all("no", ["no", "No.", "nope", "nah", "don't", "don't do it", "no, don't do that", "okay, no", "not yet", "wait", "hold on", "stop", "please don't run that", "no way", "rather not", "absolutely not", "cancel that", "forget it"]);
  assert.equal(spoken("no don't").more, undefined);
  assert.deepEqual(spoken("No, use the other file. "), { says: "no", more: "No, use the other file." });
  assert.deepEqual(spoken("that is the wrong folder, don't"), { says: "no", more: "that is the wrong folder, don't" });
});

test("a yes with something added is that yes and his next words", () => {
  assert.deepEqual(spoken("yes, and then push it to GitHub"), { says: "yes", more: "push it to GitHub" });
  assert.deepEqual(spoken("Yeah go ahead and also make it blue."), { says: "yes", more: "make it blue." });
  assert.deepEqual(spoken("ok, plus tell me when it is ready"), { says: "yes", more: "tell me when it is ready" });
});

test("what leaves a doubt is not taken for a yes, and not for a no", () => {
  all("unsure", ["yes but use the other folder", "yes only the first file", "yes, and don't touch the config", "yes?", "yes no", "no wait yes", "okay what does that do", "yes the second one", "sure, if it is safe", "thanks", "yeah nah"]);
  all("other", ["use port 4000 instead", "what does that do?", "is that safe?", "", "put the prices under the pictures", "make it blue"]);
});

test("his words become the button of the card that means them", () => {
  const there = [{ id: "once" }, { id: "always" }, { id: "reject" }], own = [{ id: "yes" }, { id: "all" }, { id: "no" }];
  assert.deepEqual(meant(there, "yeah go ahead"), { choice: "once" });
  assert.deepEqual(meant(there, "always"), { choice: "always" });
  assert.deepEqual(meant([{ id: "once" }, { id: "reject" }], "always"), { choice: "once" }, "a card without Always takes it as a yes");
  assert.deepEqual(meant(own, "yes to all"), { choice: "all" });
  assert.deepEqual(meant([{ id: "run" }, { id: "always" }, { id: "no" }], "sure"), { choice: "run" });
  assert.deepEqual([meant(there, "nope"), meant(own, "nope")], [{ choice: "reject" }, { choice: "no" }]);
  assert.deepEqual(meant(own, "no, use the other file"), { choice: "reply", text: "no, use the other file" });
  assert.deepEqual(meant(own, "yes and make it blue"), { choice: "yes", more: "make it blue" });
  assert.deepEqual([meant(own, "yes but not that one"), meant(own, "use port 4000")], ["unsure", "other"]);
});