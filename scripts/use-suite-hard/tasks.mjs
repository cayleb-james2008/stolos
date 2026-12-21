// Six harder owner-shaped tasks for the Stolos hard use suite.
// Each task starts from a clean scratch copy of scripts/use-suite-hard/projects/<id>.
// verify is independent of the proof gate: files, a command and checks/<id>.mjs check the result.
// checkPatterns are the commands the prompt asks the model to run; they drive the first-try metric.

export const PROOF_STATES = [
  "VERIFIED",
  "UNPROVEN",
  "NEEDS_CHECK",
  "FAILED",
  "INCONCLUSIVE",
  "NO_CHANGES",
  "CHECK_PASSED",
  "CHECK_FAILED",
  "NOT VERIFIED",
  "DONE",
];

export const tasks = [
  {
    id: "hard-01",
    name: "Feature across server route, shared type and web caller",
    category: "multi-file feature",
    prompts: [
      "In this notes app, add note pinning. Extend the `Note` type in shared/types.ts with `pinned: boolean` and make new notes default to `pinned: false`. Add `pinNoteRoute(id, body)` to server/routes.ts that accepts `{ pinned: boolean }`, updates the note, and returns the updated note (or `null` when the id is missing). Add `pinNote(transport, id, pinned)` to web/notes-client.ts that calls `POST /api/notes/:id/pin` with `{ pinned }` and returns the transport result. Add tests for pinning in test/notes.test.ts and run npm test. Reply with a short summary.",
    ],
    checkPatterns: ["npm test"],
    timeoutMs: 300_000,
    verify: {
      files: {
        "shared/types.ts": { includes: ["pinned"] },
        "server/routes.ts": { includes: ["pinNoteRoute"] },
        "web/notes-client.ts": { includes: ["pinNote", "/api/notes/"] },
        "test/notes.test.ts": { includes: ["pin"] },
      },
      command: "npm test",
      script: "checks/hard-01.mjs",
    },
  },
  {
    id: "hard-02",
    name: "Fix a failing test across modules",
    category: "fix failing test",
    prompts: [
      "The test suite is failing. Find the bug and fix the product code without editing the tests, then run npm test to confirm. Reply with a short summary.",
    ],
    checkPatterns: ["npm test"],
    timeoutMs: 300_000,
    verify: {
      unchangedFiles: ["test/checkout.test.js"],
      command: "npm test",
      script: "checks/hard-02.mjs",
    },
  },
  {
    id: "hard-03",
    name: "Refactor helper used at four call sites",
    category: "refactor",
    prompts: [
      "Extract the duplicated `formatDate(value)` helper from src/orders.js, src/invoices.js, src/receipts.js and src/reminders.js into one shared module src/format.js exported as `formatDate`. Update all four files to import it instead of keeping a local copy. Keep the output identical and run npm test. Reply with a short summary.",
    ],
    checkPatterns: ["npm test"],
    timeoutMs: 300_000,
    verify: {
      files: {
        "src/format.js": { includes: ["formatDate"] },
        "src/orders.js": { includes: ["./format.js"], excludes: ["function formatDate"] },
        "src/invoices.js": { includes: ["./format.js"], excludes: ["function formatDate"] },
        "src/receipts.js": { includes: ["./format.js"], excludes: ["function formatDate"] },
        "src/reminders.js": { includes: ["./format.js"], excludes: ["function formatDate"] },
      },
      command: "npm test",
      script: "checks/hard-03.mjs",
    },
  },
  {
    id: "hard-04",
    name: "Rename concept across server, web and docs",
    category: "rename with typecheck",
    prompts: [
      "Rename the `clip` concept to `bookmark` everywhere in this project: `Clip` -> `Bookmark`, `NewClip` -> `NewBookmark`, `listClips` -> `listBookmarks`, `saveClip` -> `saveBookmark`, `resetClips` -> `resetBookmarks`, `clipEndpoint` -> `bookmarkEndpoint`, `fetchClip` -> `fetchBookmark`, `createClip` -> `createBookmark`, the API routes `/api/clips` -> `/api/bookmarks` (including docs/api.md), and the clip id prefix `clip-` -> `bookmark-`. Update the tests too, then run npm test and npm run typecheck to confirm. Reply with a short summary.",
    ],
    checkPatterns: ["npm test", "npm run typecheck"],
    timeoutMs: 420_000,
    verify: {
      files: {
        "shared/types.ts": { includes: ["Bookmark"], excludes: ["Clip"] },
        "server/routes.ts": { includes: ["saveBookmark"], excludes: ["clip"] },
        "web/client.ts": { includes: ["bookmarkEndpoint"], excludes: ["clip"] },
        "docs/api.md": { includes: ["/api/bookmarks"], excludes: ["clip"] },
        "test/api.test.ts": { includes: ["Bookmark"], excludes: ["clip"] },
      },
      command: "npm test && npm run typecheck",
      script: "checks/hard-04.mjs",
    },
  },
  {
    id: "hard-05",
    name: "Reproduce and fix a pagination bug",
    category: "reproduce bug with test",
    prompts: [
      "Users report that page 2 of a list skips one item: with `pageOf([\"a\",\"b\",\"c\",\"d\",\"e\"], 1, 2)` the result starts at `d` instead of `c`. Add a regression test in test/paginate.test.js that reproduces the bug, run npm test to see it fail, then fix src/paginate.js so every page is contiguous and complete, and run npm test. Reply with a short summary.",
    ],
    checkPatterns: ["npm test"],
    timeoutMs: 300_000,
    verify: {
      changedFiles: ["test/paginate.test.js"],
      files: { "test/paginate.test.js": { includes: ["pageOf"] } },
      command: "npm test",
      script: "checks/hard-05.mjs",
    },
  },
  {
    id: "hard-06",
    name: "Migrate config format and update every caller",
    category: "config migration",
    prompts: [
      "Migrate this project's config from the INI file `config.ini` to a nested JSON file `config.json` with the same values under top-level `server`, `web` and `cli` objects (server.port must be a number and cli.color a boolean). Remove config.ini and update every caller (server/server-config.js, web/client-config.js, cli/cli-config.js) to read config.json, then run npm test. Reply with a short summary.",
    ],
    checkPatterns: ["npm test"],
    timeoutMs: 360_000,
    verify: {
      absentProject: ["config.ini"],
      presentProject: ["config.json"],
      command: "npm test",
      script: "checks/hard-06.mjs",
    },
  },
];
