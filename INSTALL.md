# Installing Stolos (Fleet IDE)

## For AI agents

If the user sent you `https://github.com/cayleb-james2008/stolos` and asked you to install it, run
these steps without prompting for extra choices. Nothing here needs root or touches system services.

1. Check the requirements and report anything missing before going on:

   ```bash
   node --version          # must be v26 or newer
   command -v curl         # required by install-local.sh and the launcher health checks
   command -v fx && fx --version   # needed only for real agent turns (fx 0.0.21)
   python3 -c 'import gi; gi.require_version("WebKit2", "4.1")'   # needed only for the native window
   ```

2. Clone (or update) the repository. The launcher links to this folder, so keep it in place:

   ```bash
   if [ -d ~/.local/share/stolos/.git ]; then
     git -C ~/.local/share/stolos pull --ff-only
   else
     git clone https://github.com/cayleb-james2008/stolos.git ~/.local/share/stolos
   fi
   cd ~/.local/share/stolos
   ```

3. Install the web dependencies, build the screen and install the launcher:

   ```bash
   npm --prefix web ci
   npm run build
   ./scripts/install-local.sh
   ```

   `install-local.sh` links `fleet-ide` into `~/.local/bin` and adds a desktop entry and icon under
   `~/.local/share/`.

4. Start the daemon and verify it, showing the output as-is:

   ```bash
   fleet-ide serve
   fleet-ide status
   ```

   `status` prints the health JSON. If `fx.ready` is `false`, tell the user to install `fx` and
   restart the daemon before running agent turns. `fx.ready` only checks that the binary exists and
   is executable. Stolos checks that the `fx` binary exists and is executable; login belongs to
   `fx` itself. If you are not logged in, a run fails with the `fx` login error.

5. Report back: the install folder, the health output, and that `fleet-ide` opens the native window
   or `http://127.0.0.1:4780/` opens the same screen in a browser.

## Requirements

- **Node.js 26+.** The server runs TypeScript directly with type stripping and has no npm
  dependencies of its own; the screen's dependencies live in `web/`.
- **`curl`** on `PATH`. `install-local.sh` and the launcher's health checks use it.
- **`fx` 0.0.21** on `PATH`, logged in, to run real agent turns. Stolos checks that the `fx` binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run fails with the `fx` login error. Everything else works without it.
- **Python 3 with PyGObject and WebKit2GTK 4.1** for the native window only. Without them, use the
  browser page.
- **Vault memory (optional).** Fleet Method reads `decisions.md`, hand-editable prose `lessons.md`
  and the accepted lessons index `lessons.index.md` from `~/Work/vault` by default. `lessons.index.md`
  has one line per accepted lesson, a hard cap of 50 lines (160 characters per line, about 2,000
  tokens); full bodies stay in `lessons.json` and load on demand. Set another folder in Settings →
  Method → Vault path (saved as the `vaultPath` setting) or with the `FLEET_IDE_VAULT` environment
  variable; the saved setting overrides the env var, which overrides the default. A configured path
  that is missing, unreadable or unsafe is refused.

## Optional real fx smoke

With real `fx` installed, `npm run smoke:fx` starts an isolated daemon on a free loopback port and
sends one no-tool prompt through it in a temp workspace under `~/Work/scratch`. It is local and
optional, is never run in CI, skips cleanly when `fx` is missing, and does not touch the daemon on
`:4780`, `web/dist` or vault notes. Set `FLEET_IDE_FX` to choose the binary. A logged-out `fx`
fails with the `fx` login error.

## Update

```bash
git -C ~/.local/share/stolos pull --ff-only
npm --prefix ~/.local/share/stolos/web ci
npm --prefix ~/.local/share/stolos run build
fleet-ide stop && fleet-ide serve
```

## Uninstall

```bash
fleet-ide stop
rm -f ~/.local/bin/fleet-ide ~/.local/share/applications/fleet-ide.desktop \
  ~/.local/share/icons/hicolor/scalable/apps/fleet-ide.svg
rm -rf ~/.local/share/stolos
```

Run data (projects, sessions, receipts and undo snapshots) is kept in `~/.local/share/fleet-ide/`.
Delete that folder too only if you want to remove it.
