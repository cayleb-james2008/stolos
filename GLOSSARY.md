# Glossary

- **Stolos**: this app. A local daemon and its window. Some file and setting names still say
  `fleet-ide`.
- **Project**: a folder on your disk that you added.
- **Run**: one conversation with the main agent in a project. The API calls it a session.
- **Turn**: one thing you asked and all the work it caused, including checks and repairs.
- **Main agent** (coordinator): the agent you talk to. It does the job and may hand parts out.
- **Helper**: a subagent working on one part. Its roles are scout, builder and reviewer; scout and reviewer are read-only and cannot run commands. Stolos decides when a helper joins a run, and keeps one only where it beats solo.
- **Engine**: the program that runs the model and its tools: `fx`, or your own Claude Code on a Claude model.
- **Chat in OpenCode**: a run that lives in your OpenCode. Stolos and OpenCode are two screens on it.
- **Panel in OpenCode**: the plugin in `opencode/`, which shows there what you asked for, who works on it and the last check.
- **Handover**: what a new engine is told when it takes over a run: what was said and done so far.
- **Box**: the sealed workspace made with bubblewrap and pasta.
- **Outside**: the rest of your computer, as seen from the box.
- **Ask**: one card waiting for your answer.
- **Check**: a command that proves something, such as a test, type check, lint or build.
- **Snapshot**: a private copy of the project's files at one moment, kept in a shadow git
  repository. Your own git is not touched.
- **Result**: the one line at the end of a turn.
- **Stolos core**: the Rattle program that picks the result word and checks an approved command.
  The **mirror** is the same rules in TypeScript, used when the program is not there.
- **Lesson**: a short note proposed from a run. You keep it or drop it.
- **Notes folder** (vault): where your project notes and rules are read from.
- **Door**: the small server inside the daemon that gives the agent `run_outside` and `plan`.
