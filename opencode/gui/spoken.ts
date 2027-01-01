// What he means by words of his own at a card that waits for his yes. He talks instead of typing, so a yes comes as "yeah
// go ahead, that is fine with me". Only words that say nothing but yes are one; what leaves a doubt is taken for neither.

/** `more`: with a yes, what he wants besides; with a no, that he gave a reason. "other": something else to do. */
export type Spoken = { says: "yes" | "always" | "no" | "unsure" | "other"; more?: string };
type Kind = "always" | "no" | "yes" | "weak" | "filler";

const IT = "(it|that|this|them|these|those)";
const FINE = "(fine|ok|okay|good|great|all right|alright|right|correct|cool|perfect|allowed)";
const LISTS: Record<Kind, string[]> = {
  always: [
    "always( (allow|yes|do|run))?( " + IT + ")?", "every time", "from now on", "(yes )?to (all|everything)( of " + IT + ")?( this turn)?", "(for )?(all of " + IT + "|everything)",
    "(don't|dont|do not|no need to|you don't (have|need) to|stop|never|quit) ask(ing)?( me)?( about " + IT + ")?( (again|anymore|any more|every time|each time))?",
  ],
  no: [
    "no", "n", "nope", "nah", "naw", "never", "no way", "hell no", "fuck no", "(absolutely|definitely|certainly|of course|please) not", "not (yet|now|" + IT.slice(1, -1) + "|ok|okay|fine|good|allowed)( one)?",
    "(i'd |i would )?rather not", "(please )?(don't|dont|do not)( (do|run|use|touch|change|write|delete|open|send|execute|allow))?( (" + IT.slice(1, -1) + "|anything))?",
    "stop( " + IT + ")?", "wait", "(hold|hang) on", "cancel( " + IT + ")?", "den(y|ied)", "reject(ed)?", "refused?", "negative", "skip " + IT, "leave (it|that|this)( alone)?", "forget (about )?" + IT, "abort",
  ],
  yes: [
    "y", "yes", "yes sir", "yeah", "yea", "yep", "yup", "yah", "ya", "ye", "sure( thing)?", "aye", "exactly", "absolutely", "definitely", "certainly", "of course", "for sure", "by all means",
    "(i )?approved?( " + IT + ")?", "granted", "permission granted", "allow(ed)?( " + IT + ")?", "accept(ed)?( " + IT + ")?", "go( right)? ahead( with " + IT + ")?", "go for it", "go on", "go", "proceed", "continue", "carry on",
    "(let's|lets) (go|do " + IT + "|run " + IT + ")", "let (it|them)( (run|go|do " + IT + "))?", "(just )?(do|run|execute|send|ship|start) " + IT + "( (command|one|step))?", "please do",
    "(sounds?|looks?|seems?) " + FINE, IT + "( is|'s| are|'re| looks| sounds) (totally |perfectly |all |completely |absolutely )?" + FINE + "( (with|by|for) me)?", FINE + " (with|by|for|to) me", "(" + IT.slice(1, -1) + " )?works( for me)?", "all good", "good to go",
    "no (problem|problems|worries|objections?|issues?)", "not a problem", "why not", "(i )?(don't|dont|do not) (mind|care)", "be my guest", "affirmative", "roger( that)?", "green light", "thumbs up",
    "you (can|may|could|should)( (do|run|use|change|write|read|open|go ahead with) " + IT + ")?", "you (have|got|have got) my (ok|okay|permission|blessing|go|yes)", "(i'm|i am|im) (totally )?" + FINE + " with " + IT, "(hell|fuck) (yeah|yes)",
  ],
  weak: ["ok", "okay", "okey", "k", "kk", "alright", "all right", "right", "fine", "good", "correct"],
  filler: [
    "please", "thanks", "thank you", "thx", "bro", "bruh", "man", "dude", "mate", "buddy", "sir", "claude", "well", "so", "uh", "um", "uhm", "hm", "hmm", "mhm", "oh", "ah", "hey", "like", "i mean", "you know", "i (think|guess|say|said)",
    "and", "then", "just", "it", "it's", "its", "that", "that's", "this", "the", "a", "is", "as", "to", "with", "for", "me", "in", "there", "here", "now", "right now", "already", "again", "really", "totally", "honestly", "actually", "whatever", "damn",
    "(fuck|screw) it", "fuck", "shit", "great", "perfect", "cool", "nice", "bet", "quickly", "yourself", "command", "step", "one", "thing",
    "((but|only|just) )*(once|this once|(this|that|one) (time|once)|for now)( only)?", "if you (want|need|must|have)( to| it| that)?",
  ],
};
const PHRASES = Object.entries(LISTS).flatMap(([kind, list]) => list.map((phrase) => [kind as Kind, new RegExp("^(?:" + phrase + ")(?= |$)")] as const));
const JOINS = new Set(["and", "also", "then", "plus", "after", "afterwards"]);
/** With one of these the yes is not for what is asked. */
const LIMITS = /\b(but|except|only|not|no|never|without|unless|instead|rather|if|until|before|first|wait|however|though|careful|\w+n't|dont)\b/;

/** The longest thing he may have meant by the next words: "no problem" is not a no. */
function next(words: string): [Kind, number] | null {
  let most: [Kind, number] | null = null;
  for (const [kind, phrase] of PHRASES) {
    const long = phrase.exec(words)?.[0].split(" ").length ?? 0;
    if (long > (most?.[1] ?? 0)) most = [kind, long];
  }
  return most;
}

export function spoken(text: string): Spoken {
  const said = [...text.matchAll(/[\p{L}\p{N}]+(?:['’]\p{L}+)*/gu)];
  const words = said.map((w) => w[0].toLowerCase().replace("’", "'"));
  const before = new Set<Kind>(), after = new Set<Kind>();
  let rest = -1;
  for (let i = 0; i < words.length; ) {
    const meant = next(words.slice(i, i + 12).join(" "));
    if (!meant && rest < 0) rest = i;
    if (meant) (rest < 0 ? before : after).add(meant[0]);
    i += meant?.[1] ?? 1;
  }
  // "Okay, no" is a no. Alone it is a yes.
  const no = before.has("no"), strong = before.has("yes") || before.has("always"), yes = strong || (before.has("weak") && !no);
  if (text.replace(/why not\s*\?/i, "").includes("?")) return { says: yes || no ? "unsure" : "other" };
  if (no) return strong ? { says: "unsure" } : { says: "no", ...(rest < 0 ? {} : { more: text.trim() }) };
  const says = before.has("always") ? "always" : "yes";
  if (rest < 0) return { says: yes ? says : words.length ? "unsure" : "other" };
  if (!yes) return after.has("no") ? { says: "no", more: text.trim() } : { says: after.has("yes") || after.has("always") ? "unsure" : "other" };
  // "Yes, and then push it": the yes, and the rest as his next words.
  let from = rest;
  while (from < words.length && JOINS.has(words[from]!)) from++;
  const joined = from > rest || JOINS.has(words[rest - 1] ?? "");
  const more = said[from] && text.slice(said[from]!.index).trim();
  return joined && more && !LIMITS.test(words.slice(rest).join(" ")) ? { says, more } : { says: "unsure" };
}

/** What he says at a card, as the button that means it. `text` is the reason for a no, `more` what he wants besides. */
export function meant(options: { id: string }[], text: string): { choice: string; text?: string; more?: string } | "unsure" | "other" {
  const has = (...ids: string[]) => options.find((o) => ids.includes(o.id))?.id;
  const { says, more } = spoken(text);
  if (says === "unsure" || says === "other") return says;
  if (says === "no") return more ? { choice: "reply", text: text.trim() } : { choice: has("no", "reject") ?? "reply", ...(has("no", "reject") ? {} : { text: text.trim() }) };
  const choice = (says === "always" && has("always", "all")) || has("yes", "once", "run");
  return choice ? { choice, ...(more ? { more } : {}) } : "unsure";
}
