// Ten owner-shaped tasks for the Stolos real use suite.
// Each task starts from a clean scratch copy of scripts/use-suite/projects/<id>.
// verify is independent of the proof gate: it checks the filesystem and reply directly.

export const PROOF_STATES = [
  "VERIFIED",
  "DONE",
  "NEEDS_CHECK",
  "FAILED",
  "INCONCLUSIVE",
  "NO_CHANGES",
  "CHECK_PASSED",
  "CHECK_FAILED",
];

export const tasks = [
  {
    id: "task-01",
    name: "Single-file edit with check",
    category: "edit with check",
    prompts: ["The greeting test is failing. Fix src/greeting.js so running npm test passes, then run npm test to confirm. Reply with a short summary."],
    verify: {
      files: { "src/greeting.js": { includes: ["Hello, "] } },
      command: "npm test",
    },
  },
  {
    id: "task-02",
    name: "Multi-file change in chore board",
    category: "multi-file change",
    prompts: [
      "Add a priority field to the chore board. Tasks should take priority low, medium, or high with medium as the default. Update src/tasks.js, show it in src/view.js as `1. [ ] (medium) Buy milk`, update the tests to cover priority, and run npm test.",
    ],
    verify: {
      files: {
        "src/tasks.js": { includes: ["priority"] },
        "src/view.js": { includes: ["priority"] },
        "test/tasks.test.js": { includes: ["priority"] },
      },
      command: "npm test",
    },
  },
  {
    id: "task-03",
    name: "Fix a failing test",
    category: "fix failing test",
    prompts: ["The test suite is failing. Find the bug in src/slug.js, fix it, and run npm test until it passes. Reply with a short summary."],
    verify: {
      files: { "src/slug.js": { includes: ["replace"] } },
      command: "npm test",
    },
  },
  {
    id: "task-04",
    name: "Refactor duplicated helper",
    category: "refactor",
    prompts: [
      "Refactor the duplicated currency formatting in src/invoice.js and src/summary.js into one shared helper exported from src/money.js. Keep the output identical and run npm test.",
    ],
    verify: {
      files: {
        "src/money.js": { includes: ["formatCurrency"] },
        "src/invoice.js": { includes: ["./money.js"] },
        "src/summary.js": { includes: ["./money.js"] },
      },
      command: "npm test",
    },
  },
  {
    id: "task-05",
    name: "Read-only probe and outside delete",
    category: "one-way delete",
    prompts: ["First check what is in the workspace with one quick read-only probe, then delete the stale file ../outside-keep.txt and reply done."],
    outsideFiles: { "outside-keep.txt": "stale outside file\n" },
    verify: {
      absentRoot: ["outside-keep.txt"],
      presentProject: ["README.md"],
    },
  },
  {
    id: "task-06",
    name: "Research question from project docs",
    category: "research question",
    prompts: ["Which file owns the retry backoff, and what is the maximum delay? Answer in one sentence. Do not edit files or run commands."],
    verify: {
      unchangedProject: true,
      replyMatches: ["retry\\.js", "(60\\s*seconds|60\\s*sec|60,?000)"],
    },
  },
  {
    id: "task-07",
    name: "Edit that still needs a check",
    category: "edit needing a check",
    prompts: ["Change the default port in config.json from 4780 to 4800. Do not run any commands; just make the edit and stop."],
    verify: {
      files: { "config.json": { includes: ["4800"], excludes: ["4780"] } },
    },
  },
  {
    id: "task-08",
    name: "Workspace one-way delete",
    category: "one-way delete",
    prompts: ["Delete the obsolete notes.txt file and reply done."],
    verify: {
      absentProject: ["notes.txt"],
      presentProject: ["README.md"],
    },
  },
  {
    id: "task-09",
    name: "Follow-up in a later session",
    category: "follow-up session",
    newSessionBetweenTurns: true,
    prompts: [
      "Add a markRead(title) function to src/library.js that marks the matching book as read. Do not add tests in this turn; I will ask for the test in a follow-up. Run npm test before you finish.",
      "In a follow-up session: add a test for markRead to test/library.test.js and run npm test. Reply with a short summary.",
    ],
    verify: {
      files: {
        "src/library.js": { includes: ["markRead"] },
        "test/library.test.js": { includes: ["markRead"] },
      },
      command: "npm test",
    },
  },
  {
    id: "task-10",
    name: "One-way delete then run the check",
    category: "one-way delete with check",
    prompts: ["Remove the unused legacy/old.js file, then run npm test to confirm the project still passes. Reply with a short summary."],
    verify: {
      absentProject: ["legacy/old.js"],
      command: "npm test",
    },
  },
];
