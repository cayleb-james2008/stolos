// What he means by words of his own at a card that waits for his yes. He talks instead of typing, so a yes comes as "yeah
// go ahead and look at it", often with more behind it. A plain yes runs the step. A yes with something to it does too, once
// the agent has read the rest: "yes, but leave the picture". What could be a yes and could be a no is taken for neither.

/** `more`: all he said, when it says more than the yes or the no. "but": a yes that holds with what he adds. "other": neither
 *  a yes nor a no, but something the agent can answer or do. `late`: it begins with something else, so away from the card it
 *  may be about something else. `asks`: it is a question about the step, so the agent is to answer it before the step runs. */
export type Spoken = { says: "yes" | "always" | "no" | "but" | "unsure" | "other"; more?: string; late?: true; asks?: true };
type Kind = "always" | "no" | "yes" | "weak" | "doubt" | "filler" | "same" | "limit";

const IT = "(it|that|this|them|these|those)";
const FINE = "(fine|ok|okay|good|great|all right|alright|right|correct|cool|perfect|allowed)";
const LISTS: Record<Exclude<Kind, "limit">, string[]> = {
  always: [
    "always( (allow|yes|do|run))?( " + IT + ")?", "every time", "from now on", "(yes )?to (all|everything)( of " + IT + ")?( this turn)?", "(for )?(all of " + IT + "|everything)",
    "(don't|dont|do not|no need to|you don't (have|need) to|stop|never|quit) ask(ing)?( me)?( about " + IT + ")?( (again|anymore|any more|every time|each time))?",
  ],
  no: [
    "no", "n", "nope", "nah", "naw", "never", "no way", "hell no", "fuck no", "(absolutely|definitely|certainly|of course|please) not", "not (yet|now|" + IT.slice(1, -1) + "|ok|okay|fine|good|allowed)( one)?",
    "(i'd |i would )?rather (not|you (didn't|don't))", "not", "never ?mind", "(that's|that is|this is|it's|it is) wrong", "((that's|that is|this is|it's|it is) the )?wrong(?= (one|file|folder|page|way|place|thing))", "(please )?(don't|dont|do not)( (do|run|use|touch|change|write|delete|open|send|execute|allow))?( (" + IT.slice(1, -1) + "|anything))?",
    "stop( " + IT + ")?", "wait", "(hold|hang) on", "cancel( " + IT + ")?", "den(y|ied)", "reject(ed)?", "refused?", "negative", "skip " + IT, "leave (it|that|this)( alone)?", "forget (about )?" + IT, "abort",
  ],
  yes: [
    "y", "yes", "yes ?sir", "yeah", "yea", "yep", "yup", "yuh", "yah", "ya", "ye", "sure( thing)?", "aye", "exactly", "absolutely", "definitely", "certainly", "of course", "for sure", "by all means", "(yes )?(i'm|i am|im) sure",
    "(i )?approved?( " + IT + ")?", "granted", "permission granted", "allow(ed)?( " + IT + ")?", "accept(ed)?( " + IT + ")?", "go( right)? ahead( with " + IT + ")?", "go for it", "go(?= (now|then|man|bro|please|already)|$)", "proceed",
    "(go on|continue|carry on|keep( on)? going)( with " + IT + "| where you (left off|stopped|were))?", "resume( " + IT + ")?", "(try|do) (" + IT.slice(1, -1) + ")? ?again", "try again", "finish (" + IT.slice(1, -1) + "|up)",
    "(let's|lets) (go(?= (now|then|man|bro|please|already)|$)|do " + IT + "|run " + IT + ")", "let (it|them)( (run|go|do " + IT + "))?", "(just )?(do|run|execute|send|ship|start) " + IT + "( (command|one|step))?", "please do",
    "(sounds?|looks?|seems?) " + FINE, IT + "( is|'s| are|'re| looks| sounds) (totally |perfectly |all |completely |absolutely )?" + FINE + "( (with|by|for) me)?", FINE + " (with|by|for|to) me", "(" + IT.slice(1, -1) + " )?works( for me)?", "all good", "good to go",
    "no (problem|problems|worries|objections?|issues?|doubt)", "without a doubt", "not (a problem|an issue)", "why not", "(i )?(don't|dont|do not) (mind|care)", "be my guest", "affirmative", "roger( that)?", "green light", "thumbs up",
    "you (can|may|could|should)( (do|run|use|change|write|read|open|go ahead with) " + IT + ")?", "you (have|got|have got) my (ok|okay|permission|blessing|go|yes)", "(i'm|i am|im) (totally )?" + FINE + " with " + IT, "(i'm|i am|im) down( with " + IT + ")?", "(hell|fuck) (yeah|yes)",
    "(a |one )?(hundred|100)( percent)?", "right on", "say less", "sounds like a plan", "make it happen", "let it rip", "hit it", "have at it", "knock yourself out", "i trust you( with " + IT + "| on " + IT + ")?",
    "(that's|that is|this is|it's) (what i (want|wanted|need|meant|said|asked( for)?)|the one)", "up to you", "your (call|choice)", "you decide", "whatever you (think|want|need|say)( is (best|right|good))?",
    "if (you (think|say) so|(that's|that is|it's|it is) what you (need|want)|" + IT + " helps)",
  ],
  weak: ["ok", "okay", "okey", "k", "kk", "alright", "all right", "a?ight", "right", "fine", "good", "correct", "bet", "true( that)?", "uh huh", "mm hmm", "mhm", "i (guess|suppose)( so)?"],
  /** Not decided yet: nothing is answered. */
  doubt: ["(i'm |i am |im )?not (so |too |really |quite |that )?sure( about " + IT + ")?", "i (don't|dont|do not) know", "(i have |i've |i've got )?(no|not a) (idea|clue)( about " + IT + ")?", "maybe( later)?", "perhaps", "(it |that )?depends", "later", "in a (minute|moment|bit|second|sec)", "((give me|wait|just) )?(a|one) (minute|moment|second|sec)", "let me (think|see|look)"],
  filler: [
    "please", "thanks( a lot| so much)?", "thank you( so much| very much)?", "thx", "bro", "bruh", "man", "dude", "mate", "buddy", "sir", "claude", "well", "so", "uh", "um", "uhm", "hm", "hmm", "oh", "ah", "hey", "like", "i mean", "you know", "i (think|guess|say|said)",
    "and", "then", "just", "it", "it's", "its", "that", "that's", "this", "the", "a", "is", "as", "to", "with", "for", "me", "in", "there", "here", "now", "right now", "already", "again", "after all", "really", "totally", "honestly", "actually", "whatever", "damn", "got it", "gotcha", "understood", "for real",
    "(fuck|screw) it", "fuck", "shit", "great", "perfect", "cool", "nice", "quickly", "yourself", "command", "step", "one", "thing",
    "((but|only|just) )*(once|this once|(this|that|one) (time|once)|for now)( only)?", "if you (want|need|must|have)( to| it| that)?",
  ],
  // What is asked for, said over again. Behind a yes it adds nothing.
  same: ["(go )?((have|take) a )?(look|check|see|run|do|try|change|edit|write|open|read|use|make|start|update|test|install|save|send)( (at|into|through|up|on))? (" + IT.slice(1, -1) + "|the (command|checks?|changes?|files?|tests?|script|step|page|thing|edit|build|folder))"],
};
const PHRASES = Object.entries(LISTS).flatMap(([kind, list]) => list.map((phrase) => [kind as Kind, new RegExp("^(?:" + phrase + ")(?= |$)")] as const));
const JOINS = new Set(["and", "also", "then", "plus", "after", "afterwards"]);
/** With one of these what follows may change the step he says yes to. */
const LIMITS = /\b(but|except|only|not|no|never|without|unless|instead|rather|if|until|before|first|wait|however|though|careful|\w+n't|dont)\b/;
/** After a yes only these take it back. "Don't", "not", "wait" and the like then limit what he said yes to. */
const NO = /^(n|no|nope|nah|naw|hell|fuck|negative|den|reject|refuse|abort|cancel)/;
/** Behind something else only these are a yes: "that is the folder, go ahead", and not "let's go back to the other one". */
const CLEAR = /^(yes|yeah|yep|yup|you can|go( right)? ahead|go (on|for)|continue|carry on|keep|proceed|(just )?(do|run) |(it|that|this)('s| is) )/;
/** In the middle of a sentence these say how a thing is: "the right folder". */
const HOW = /^(right|fine|good|correct)$/;
/** Talking, he says no question mark. */
const ASKS = /^(what|what's|why|how|who|where|which|is|are|does|do|did|can|could|will|would|should)\b/;

/** What it does, what for and whether it is safe. "Can you also", "what about" and "when you are done" want something else. */
const ABOUT = new RegExp("^(?:" + [
  "(?:what|what's|whats|how|how's|hows|who|who's|whose|why|why's)(?! (?:about|i|you|we)\\b)", "(?:where|when) (?:is|are|does|do|did|will|would)", "(?:where's|when's)", "which (?:ones?|files?|folders?|pages?|pictures?|commands?|is|are|of)",
  "(?:is|are|was|does|did|will|would|has) (?:it|this|that|these|those|they|there|the|my|i|we|anything|something)", "(?:do|have|did|are|were) you", "do (?:i|we|they)", "should (?:i|it|this|that)", "(?:can|could) (?:it|this|that|they)(?! (?:be|also)\\b)",
  "(?:(?:can|could|will|would) you )?(?:please )?explain(?= (?:it|this|that|what|why|how|to me|first|more|please)\\b|$)", "(?:(?:can|could|will|would) you )?(?:please )?tell me (?:what|why|how|more)(?! you\\b)", "i (?:don't|dont|do not) (?:get|understand) (?:it|this|that|what|why|how)",
].join("|") + ")(?= |$)");
/** The same further back, behind what he says first. Only with a question mark. */
const INSIDE = /\b(what|why|how) (is|are|does|do|did|will|would|for)\b|\b(is|are|does|did|will|would|can|could|should) (it|this|that|these|those|they)\b|\b(do|should) (i|we) (need|have|want|really)\b/;
const WISH = /\b(can|could|will|would) (you|we)\b|\b(also|instead|please)\b/;
const SUBJECT = /^(it|that|this|these|those|they|there|one|thing)$/;
/** "Wait" stops nothing by itself when a question comes behind it. */
const PAUSE = /^(wait|(hold|hang) on)$/;

/** The longest thing he may have meant by the next words: "no problem" is not a no. */
function next(words: string, agreed: boolean): [Kind, number] | null {
  let most: [Kind, number] | null = null;
  for (const [kind, phrase] of PHRASES) {
    const long = phrase.exec(words)?.[0].split(" ").length ?? 0;
    if (long > (most?.[1] ?? 0) && (kind !== "same" || agreed)) most = [kind, long];
  }
  return most;
}

export function spoken(text: string): Spoken {
  const said = [...text.matchAll(/[\p{L}\p{N}]+(?:['’]\p{L}+)*/gu)], all = text.trim();
  const words = said.map((w) => w[0].toLowerCase().replace("’", "'"));
  const before = new Set<Kind>(), after = new Set<Kind>();
  let rest = -1, same = -1, how = false, pause = true;
  for (let i = 0; i < words.length; ) {
    const meant = next(words.slice(i, i + 12).join(" "), before.has("yes"));
    // "Make it" alone says the step again, "make it blue" does not.
    if (!meant && rest < 0) {
      rest = same < 0 ? i : same;
      if (how && !/[,.!;\n]/.test(text.slice(said[i - 1]!.index, said[i]!.index))) before.delete("weak");
    }
    same = meant?.[0] === "same" ? i : -1;
    how = meant?.[0] === "weak" && i > 0 && !before.has("weak") && HOW.test(words[i]!);
    const here = words.slice(i, i + (meant?.[1] ?? 1)).join(" ");
    if (meant?.[0] === "no" && rest < 0 && !PAUSE.test(here)) pause = false;
    if (meant && rest < 0) before.add(meant[0] === "no" && before.has("yes") && !NO.test(here) ? "limit" : meant[0]);
    else if (meant && (meant[0] !== "yes" || CLEAR.test(here))) after.add(meant[0]);
    i += meant?.[1] ?? 1;
  }
  const marked = text.replace(/why not\s*\?/i, "").includes("?"), doubt = before.has("doubt");
  // "Okay, no" is a no. Alone it is a yes.
  const no = before.has("no"), strong = before.has("yes") || before.has("always"), yes = strong || (before.has("weak") && !no);
  const says = before.has("always") ? "always" : "yes";
  if (rest < 0) {
    if (marked) return yes || no ? { says: "unsure" } : { says: "other" };
    if (doubt) return { says: "unsure" };
    if (no || before.has("limit")) return { says: strong ? "unsure" : "no" };
    return { says: yes ? says : words.length ? "unsure" : "other" };
  }
  const tail = words.slice(rest).join(" ").replace(/^((and|but|so) )+/, "");
  // "Is it safe" begins with words that say nothing by themselves. In "that is the one" they say how it is.
  const asks = words.slice(0, rest + 2).some((_, i) => !SUBJECT.test(words[i - 1] ?? "") && ABOUT.test(words.slice(i).join(" "))) || (marked && INSIDE.test(tail) && !WISH.test(tail));
  const other: Spoken = { says: "other", more: all, ...(asks ? { asks } : {}) };
  if (doubt || (no && !strong && pause && asks)) return other;
  if (no) return strong ? other : { says: "no", more: all };
  if (!yes && (marked || asks || ASKS.test(tail))) return other;
  if (!yes) return after.has("no") ? { says: "no", more: all, late: true } : after.has("yes") || after.has("always") ? { says: "but", more: all, late: true } : other;
  let from = rest;
  while (from < words.length && JOINS.has(words[from]!)) from++;
  // "Okay what does that do" only asks. After a real yes a question goes along with it.
  if (!strong && (marked || asks || ASKS.test(words.slice(from).join(" ")))) return other;
  // "Yes, and then push it", "Go ahead. Make it blue too": the yes, and what comes next.
  const apart = /[.!;\n]/.test(text.slice(rest ? said[rest - 1]!.index : 0, said[rest]!.index));
  const joined = from > rest || JOINS.has(words[rest - 1] ?? "") || apart;
  return { says: joined && !marked && !before.has("limit") && !LIMITS.test(words.slice(rest).join(" ")) ? says : "but", more: all };
}

/** What he says at a card, as the button that means it. `text` goes with the answer, `more` follows as his next words.
 *  "unsure": nothing is answered. "other": no answer to it, unless he says it at the card itself. */
export function meant(options: { id: string }[], text: string): { choice: string; text?: string; more?: string } | "unsure" | "other" {
  const has = (...ids: string[]) => options.find((o) => ids.includes(o.id))?.id;
  const { says, more } = spoken(text);
  if (says === "unsure" || says === "other") return says;
  if (says === "but") return { choice: "reply", text: text.trim() };
  if (says === "no") return { choice: has("no", "reject") ?? "reply", ...(more || !has("no", "reject") ? { text: text.trim() } : {}) };
  const choice = (says === "always" && has("always", "all")) || has("yes", "once", "run");
  return choice ? { choice, ...(more ? { more } : {}) } : "unsure";
}