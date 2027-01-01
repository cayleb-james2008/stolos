# The Rattle core

`core/rattle/src/main.rt` is one small program written in
[Rattle](https://github.com/anthropics/rattle). The daemon hands it a file of plain facts and it
answers. The contract and the table of words are in
[core/rattle/README.md](../core/rattle/README.md).

## What it decides

- **How a turn ended.** Facts in: the snapshot before and after, each check with the files it saw
  and its exit code, the same check on the old files, whether you stopped it. A word
  and one sentence come out. Only a check that left exactly the final files counts.
- **Whether an approved command may run.** `RUN` only while there are more yeses than uses for
  that exact command.

It is kept apart so that the rule for saying "done" is a few hundred lines with no I/O beyond one
file, and no part of it reads shell text. What a command can touch is the box's job.

## The TypeScript mirror

`server/src/verdict.ts` writes the facts, runs `core/build/stolos-core` with a 3 second limit
(`STOLOS_CORE` names another binary) and removes the file. It also holds the same rules in
TypeScript. If the binary is missing, fails or answers something unknown, the mirror answers and
the result says so: under "How do you know?" it reads "The backup rules, not the Rattle core".

## Build and prove

```sh
npm run core:build   # quick, unproved; needs the compiler in core/rattle-build/ (not in git)
npm run core:prove   # through Rattle's Bazel proof rules, then installed
```

`core:prove` needs a Rattle checkout with its compiler and AnTT bootstrapped (`RATTLE_SRC`), and
Bazel 9. It runs `server/test/core.test.ts` against the new binary before installing it, and keeps
the theorem file beside the binary. The test holds the binary and the mirror to the same table and
to 2,000 random fact files.

`scripts/update-live.sh` keeps the proved binary while `core/rattle/src` is the same. When it changed and cannot be
proved on that computer, the old binary goes and the mirror answers.

## Limits

- The theorem covers Rattle's proof verdict on this program and its library and backend chain.
  Rattle's compiler, the AnTT checker and some library modules are trusted.
- The mirror is tested against the binary, not proved equal.
- The core judges the facts it is given. TypeScript collects them, and the exit code of an
  agent-run check comes from `fx`. A proof says nothing about whether your tests are good.
- Rattle is a research preview, x86-64 Linux only, and not security audited.
- The binary is not in git or in releases. A fresh clone and CI use the mirror.
