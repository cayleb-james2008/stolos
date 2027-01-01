// A yes he says is a yes, a no is a no, and whatever else he says with it reaches the agent whole.
import test from "node:test";
import assert from "node:assert/strict";
import { meant, spoken } from "../../opencode/gui/spoken.ts";
import { hisAnswer, saysYes, toAgent } from "../../opencode/gui/words.ts";

const all = (says: string, list: string[]) => {
  for (const text of list) assert.equal(spoken(text).says, says, text);
};
/** Nothing he said goes along: it says no more than the yes or the no. */
const plain = (says: string, list: string[]) => {
  for (const text of list) assert.deepEqual(spoken(text), { says }, text);
};

test("every way he says yes is one, and nothing else", () => {
  plain("yes", [
    "yes go ahead, that is fine with me", "yeah go ahead, do it", "yes", "Yes.", "yeah", "yep", "sure", "sure thing", "ok", "Okay!", "alright", "go for it", "Yeah, whatever.", "yes please", "please do", "do it", "just do it", "bro just do it",
    "that's fine", "That’s fine by me", "sounds good", "looks good to me", "no problem", "no worries, go ahead", "why not?", "I don't mind", "of course", "yes yes yes", "okay so go ahead", "yes you can run that", "fuck it, do it", "hell yeah",
    "yes, just this once", "yes but only this time", "I'm okay with that", "yeah that's totally fine", "allow it", "approved", "yes, run it", "yes run that command please", "go", "all good, thanks", "y", "you have my permission", "yeah I think that's fine",
    "bet", "aight bet", "say less", "yessir", "I'm down", "right on", "true", "make it happen", "sounds like a plan", "yeah bro go ahead I trust you", "yes that's what I want", "that's the one", "no doubt", "up to you", "you decide", "whatever you think is best", "I guess so",
    "yes I'm sure", "uh huh", "yeah thank you so much", "try again", "yes, keep going", "resume", "yes continue where you left off", "go on after all",
  ]);
});

test("a yes that only says the step over again is no order of its own", () => {
  plain("yes", ["yeah sure man go ahead and look at it", "yes run the check", "yes, take a look at the files", "sure, go check it", "yeah make the change", "yes go ahead and run the tests"]);
  all("other", ["run the check", "look at it"]);
});

test("always, no, and no with a reason", () => {
  plain("always", ["always", "yes, always", "always allow this", "yes and don't ask me again", "stop asking", "yes to all of them", "you don't have to ask me every time"]);
  plain("no", ["no", "No.", "nope", "nah", "don't", "don't do it", "no, don't do that", "okay, no", "not yet", "wait", "hold on", "stop", "please don't run that", "no way", "rather not", "absolutely not", "cancel that", "forget it", "not like that", "I'd rather you didn't", "nevermind", "that's wrong", "not really"]);
  assert.deepEqual(spoken("No, use the other file. "), { says: "no", more: "No, use the other file." });
  assert.deepEqual(spoken("that is the wrong folder, don't"), { says: "no", more: "that is the wrong folder, don't" });
  for (const text of ["not the last one", "not until the build is done", "not that way", "wrong file", "nah I'm good"]) assert.deepEqual(spoken(text), { says: "no", more: text });
  assert.deepEqual(spoken("the other folder, don't touch this one"), { says: "no", more: "the other folder, don't touch this one", late: true });
});

test("a yes with something added is that yes, and all he said goes along, word for word", () => {
  for (const text of ["yes, and then push it to GitHub", "Yeah go ahead and also make it blue.", "ok, plus tell me when it is ready", "yes run the check, and when you are done tell me how it went", "Go ahead. Make it blue too"]) assert.deepEqual(spoken(text), { says: "yes", more: text });
});

test("a yes that holds with something is read before the step runs", () => {
  const limits = ["yes go ahead but leave the picture as it is", "yes but use the other folder", "yes only the first file", "yes, and don't touch the config", "yes the second one", "sure, if it is safe", "okay but not the last line", "yes, wait for the build first"];
  all("but", limits);
  for (const text of limits) assert.deepEqual(spoken(text), { says: "but", more: text });
  // Said elsewhere than at the card, these may be about something else.
  for (const text of ["that is the right folder, go ahead", "make the header blue and go on"]) assert.deepEqual(spoken(text), { says: "but", more: text, late: true });
});

test("what could be a yes and could be a no is neither, and a question or an order goes to the agent", () => {
  all("unsure", ["not sure", "I'm not sure", "maybe later", "I don't know", "one sec", "give me a minute", "yes?", "yes no", "no wait yes", "thanks", "yeah nah", "yeah no don't run that one please"]);
  all("other", ["use port 4000 instead", "what does that do?", "okay what does that do", "is that safe?", "", "put the prices under the pictures", "make it blue", "yeah no leave the picture alone", "I'm not sure, what does it do", "what's wrong with it", "can you not do that", "let's go back to the other one", "go back and fix the header", "the wrong colour is on the home page"]);
});

test("a question about the step is told apart from a wish for something else", () => {
  const asks = [
    "what does it do exactly", "hmm i am not really sure what that is, what does it do exactly and do i need it", "what is that", "wait what does that do", "okay but what does it do", "why do you need that", "why", "is it safe", "is that going to delete my pictures?",
    "will it delete my photos", "how long does that take", "do i need it", "do we have to", "are you sure", "explain it to me", "can you explain what that does", "i don't get it", "no idea what that is", "which file is that", "the photo folder, is that the one with the summer pictures?", "does this cost anything", "should i say yes",
  ];
  const wishes = [
    "can you also put the phone number in the footer", "what about the footer, can you do that too", "make it blue", "and the second thing, take the newsletter out", "how i want it is darker", "what i want is a real shop", "when you are done tell me what you changed", "do the footer first", "have a look at the other page first",
    "can you put the phone number in the footer, is that ok?", "where it says shop put store", "tell me when it is ready", "can we make it blue",
  ];
  for (const text of asks) assert.deepEqual([spoken(text).says, spoken(text).asks], ["other", true], text);
  for (const text of wishes) assert.equal(spoken(text).asks, undefined, text);
  plain("no", ["wait", "hold on", "hang on"]);
  assert.equal(spoken("wait, use the other folder").says, "no");
});

test("his words become the button of the card that means them", () => {
  const there = [{ id: "once" }, { id: "always" }, { id: "reject" }], own = [{ id: "yes" }, { id: "all" }, { id: "no" }];
  assert.deepEqual(meant(there, "yeah go ahead"), { choice: "once" });
  assert.deepEqual(meant(there, "always"), { choice: "always" });
  assert.deepEqual(meant([{ id: "once" }, { id: "reject" }], "always"), { choice: "once" }, "a card without Always takes it as a yes");
  assert.deepEqual(meant(own, "yes to all"), { choice: "all" });
  assert.deepEqual(meant([{ id: "run" }, { id: "always" }, { id: "no" }], "sure"), { choice: "run" });
  assert.deepEqual([meant(there, "nope"), meant(own, "nope")], [{ choice: "reject" }, { choice: "no" }]);
  assert.deepEqual(meant(own, "no, use the other file"), { choice: "no", text: "no, use the other file" });
  assert.deepEqual(meant(own, "yes and make it blue"), { choice: "yes", more: "yes and make it blue" });
  assert.deepEqual(meant(own, "yes but not that one"), { choice: "reply", text: "yes but not that one" });
  assert.deepEqual([meant(own, "yes no"), meant(own, "use port 4000")], ["unsure", "other"]);
});

test("the agent hears which of the three it was, and his words are found again in what it was told", () => {
  for (const [words, no, yes] of [["yes but leave the picture", false, true], ["what does that do?", false, false], ["no, the other page", true, false], ["the other page", true, false]] as const) {
    const told = toAgent(words, no);
    assert.ok(told.includes(`"${words}"`), told);
    assert.equal(saysYes(words), yes, words);
    assert.equal(/call it again unchanged/.test(told), yes, told);
    for (const text of [told, "Error: " + told, told + "\n    at <program>:3:1"]) assert.deepEqual(hisAnswer(text), { no, words });
  }
  assert.deepEqual([hisAnswer("Permission.DeclinedError"), hisAnswer("a.md is not there")], [{ no: true, words: "" }, null]);
});