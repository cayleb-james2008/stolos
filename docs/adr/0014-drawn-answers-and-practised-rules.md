# ADR 0014: Drawn answers, and rules that had to prove themselves

- Date: 2026-12-22
- Status: Accepted

## Context

The owner asked for a coordinator that improves itself and for answers that are more than text. Two
things were measured first, with a small free model, because he uses such models daily:

- The old "lessons" had saved seven stock sentences in two weeks. None was kept, and none reached an
  agent. Writing down what a model says about its own work teaches nothing.
- A rule in the long instructions was followed 1 time in 6. The same rule in one line next to the
  message was followed 12 times in 12, on two sets of questions.

## Decision

- **What must hold every time goes next to the message:** the line about drawn answers and the learned
  rules. The long instructions only explain.
- **Drawn answers are plain text.** A fenced `ui` block with one JSON object per piece, read by
  Stolos's own parser. No package: one we tried added text to a small fix and reported installs to a
  third party, another produced 7 valid answers in 28. What cannot be read is shown as text.
- **A rule is kept only when it made the difference.** After a correction, while nothing else runs, a
  model names the rule, what any good answer must fulfil, and a similar request. A blind judge must
  first tell the corrected answer from the uncorrected one. Then the request and the similar request
  are each repeated twice on a copy with the rule and twice without it: both jobs must come out right
  both times with the rule and wrong both times without it, so a rule that does nothing passes one
  job at most 1 time in 16, and earlier rules must still hold.
- **A judge, not a hidden test.** The first real try had a perfect rule and three right answers, and a
  fixed test refused two of them for their wording. Open requests have many right answers.
- **A rule stays in the project it came from** until the user makes it general. It is written by a
  model from what is in that project, and must not reach others on the model's word alone.

## Consequences

- Practice costs model time. It runs only on services that go through Stolos's own proxy, leaves a plan
  alone that is more than 60% used, takes at most three requests a day, and can be switched off.
- The judge is a model and can be wrong. The numbers on the screen say how often it was tried, not more.
- A correction of any request in a run is practised, as is a check that failed, was fixed, and the same check passed.