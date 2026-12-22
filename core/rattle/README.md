# Stolos core (Rattle)

`src/main.rt` is one small program, built to `core/build/stolos-core`. It takes plain facts and
answers. It never reads shell text to guess what a command does; the box decides what a command
can touch.

## Contract

The file named by `argv[1]`, one fact per line, fields separated by one space. Text from outside
is percent-encoded so that it stays printable ASCII.

```
stolos-facts 1
start <tree>
end <tree>
files <n>                                        # how many files differ
stopped <word>                                   # only when the turn did not end by itself
check <before-tree> <after-tree> <exit|-> <agent|stolos> <command>
before <exit|->                                  # the last failed check, run on the earlier files
outside <n>                                      # approved commands that ran outside the box
```

Only `start` and `end` are required, and only `check` may repeat. The answer is a word on line 1
and one sentence on line 2. Only a check whose after-tree equals `end` counts, and the last one wins.

| word | when |
| --- | --- |
| `STOPPED` | `stopped` is present |
| `ANSWERED` | end = start, no check of these files |
| `CHECKED` / `CHECK_FAILED` | end = start, the check passed / did not |
| `VERIFIED` | files changed, the check exited 0 |
| `FAILED` | the check did not pass, and `before` is 0 or absent |
| `FAILED_BEFORE` | the check did not pass, and `before` is not 0 |
| `UNCHECKED` | files changed, no check of these files |
| `BAD_FACTS` | anything malformed, or no `start` or `end` |

The second question, whether an approved command may run:

```
stolos-door 1
command <sha256>
yes <sha256>
used <sha256>
```

`RUN` only while the matching `yes` lines outnumber the matching `used` lines, else `HOLD`.

`server/src/verdict.ts` writes the file, runs the binary with a 3 s limit and removes the file. It
also holds the TypeScript mirror, used (and reported as `source: "ts"`) when the binary is missing,
fails or answers something unknown. `STOLOS_CORE` overrides the binary path.
`server/test/core.test.ts` holds both to the table above and to 2,000 random files.

## Build

- `npm run core:build` — quick **unproved** build with the compiler in git-ignored `core/rattle-build/`.
- `npm run core:prove` — builds through Rattle's Bazel proof rules (needs a Rattle checkout, its
  bootstrapped compiler and AnTT, and Bazel 9), checks parity with the mirror, then installs the
  binary with its theorem file (same name, ending
  `.theorem`) beside it.

The theorem covers Rattle's MIR proof verdict for this program and the logic, library and backend
theorem chain. Rattle leaves its compiler, the AnTT checker and some library modules trusted, and
parity with the mirror is tested, not proved. Rattle is a research preview, x86-64 Linux only.
