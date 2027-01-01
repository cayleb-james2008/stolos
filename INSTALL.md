# Installing Stolos

Nothing here needs root or touches a system service. If you are a coding agent that was asked to
install Stolos, run these steps in order and report anything missing before you go on.

## 1. Check what it needs

```bash
node --version                            # v26 or newer
command -v git curl bwrap pasta           # bwrap is in "bubblewrap", pasta in "passt"
fx --version                              # 0.0.21, the engine
command -v chromium google-chrome brave   # one of them is enough; Edge works too
```

| Missing | What happens |
| --- | --- |
| `node`, `curl` | It does not install. |
| `git` | No snapshots, so no run can start. |
| `bwrap`, `pasta` | No sealed box: the agent asks before each edit and command, and no check runs. |
| `pesto` (newer versions of passt) | A server started in the box cannot be opened from your browser. |
| `fx` | The app opens, but no run can start. |
| A Chromium browser | The app opens as a tab in your default browser. |

## 2. Get it and build it

The launcher links to this folder, so keep it where it is.

```bash
git clone https://github.com/cayleb-james2008/stolos.git ~/.local/share/stolos
cd ~/.local/share/stolos
npm --prefix web ci
npm run build
./scripts/install-local.sh
```

`install-local.sh` links `fleet-ide` into `~/.local/bin` and adds a desktop entry and an icon under
`~/.local/share/`.

## 3. Start it

```bash
fleet-ide serve     # starts the app and prints its address
fleet-ide status    # prints its health
fleet-ide           # opens the window
```

If `fx.ready` is `false` in the health text, `fx` was not found. If `box.ready` is `false`, it says
what is missing for the sealed box.

On Ubuntu, a program in a box may live on when Stolos itself is killed: AppArmor does not let `pasta`
end it. Stopping a run or closing Stolos ends it as everywhere.

## 4. Connect a model

Open Settings, then Models.

- **Claude:** install Claude Code, run `claude` in a terminal and sign in there. Stolos starts that program and never
  sees the sign-in. The program itself has to be found on your `PATH` or where its installer puts it; a script named
  `claude` is not used.
- **ChatGPT:** sign in through `fx` (`fx login codex` in a terminal).
- **OpenCode Go or OpenRouter:** paste a key.

A key is stored in your system keyring; without one it is
kept in a file only you can read, under `~/.local/share/fleet-ide/`.

To see the whole path work once with a real model, run `npm run smoke`. It does one small job in a
throwaway copy of the app, on a free model unless you name another with
`-- --model <connection>/<id>`.

## 5. With OpenCode

Your chats need no setup. Stolos finds the server OpenCode 2 runs on this computer, lists your chats of the last 30 days and
starts new runs there. To keep the two apart, set `STOLOS_OPENCODE_SERVICE=off` for the app
(`systemctl --user edit fleet-ide`, under `[Service]`: `Environment=STOLOS_OPENCODE_SERVICE=off`).

The panel inside OpenCode is a plugin in this folder. Name it in `~/.config/opencode/opencode.jsonc`, with your own path:

```jsonc
"plugins": ["/home/YOU/.local/share/stolos/opencode"]
```

It shows within a few seconds, also when OpenCode is open already. Should OpenCode ask whether it may load it, say yes.
`Ctrl+Shift+H` opens and closes the panel.

## Your notes

Stolos starts the agent with your rule file (`~/.agents/AGENTS.md`), your notes folder
(`~/Work/vault`) and the last runs in the project. With [Fleet](docs/architecture.md#fleets-note-on-each-message)
on the computer it is also told which note is the project's, and gets your rules for the kind of work each
message asks for; without it, only a pointer to the folder.
The agent can add a dated line to the project's note, three per request at most, and you see each one.
Choose another folder in Settings (Memory folder), or with `FLEET_IDE_VAULT`. Without such a folder it
works the same, only without notes.

## Update

```bash
cd ~/.local/share/stolos && ./scripts/update-live.sh
```

It refuses while a run is working, and goes back to the version you had when something fails. A proved
Rattle core stays as it is until its source changes ([docs/rattle.md](docs/rattle.md)); without one the same
rules in TypeScript answer, and nothing else is needed.

## Remove

```bash
fleet-ide stop
rm -f ~/.local/bin/fleet-ide ~/.local/share/applications/fleet-ide.desktop \
  ~/.local/share/icons/hicolor/scalable/apps/fleet-ide.svg
rm -rf ~/.local/share/stolos
```

Your runs, settings and snapshots are in `~/.local/share/fleet-ide/`. Delete that folder too if you
want them gone.
