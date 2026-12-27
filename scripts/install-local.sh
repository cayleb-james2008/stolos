#!/usr/bin/env bash
# Install the Stolos launcher, desktop entry, and persistent user systemd unit (no root, never restarts live daemon unless --start is passed).
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
BIN="$HOME/.local/bin"
APPS="$HOME/.local/share/applications"
ICONS="$HOME/.local/share/icons/hicolor/scalable/apps"
UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
START_NOW=0
for arg in "$@"; do
  case "$arg" in
    --start) START_NOW=1 ;;
    *) echo "install-local: unknown option '$arg'" >&2; exit 2 ;;
  esac
done

for cmd in node curl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "install-local: '$cmd' is required but was not found on PATH" >&2
    exit 1
  fi
done
NODE_BIN="$(command -v node)"
for cmd in git bwrap pasta; do
  command -v "$cmd" >/dev/null 2>&1 || echo "install-local: warning: '$cmd' not found; agent runs need it" >&2
done
found=""
for cmd in chromium chromium-browser google-chrome-stable google-chrome brave brave-browser microsoft-edge-stable microsoft-edge; do
  if command -v "$cmd" >/dev/null 2>&1; then found="$cmd"; break; fi
done
[ -n "$found" ] || echo "install-local: warning: no Chromium, Chrome, Brave or Edge found; Stolos will open as a tab in your default browser" >&2

mkdir -p "$BIN" "$APPS" "$ICONS" "$UNITS"
ln -sfn "$HERE/bin/fleet-ide" "$BIN/fleet-ide"
cp -f "$HERE/packaging/fleet-ide.svg" "$ICONS/fleet-ide.svg"

esc() { printf '%s' "$1" | sed 's/[#&\\]/\\&/g'; }
BIN_ESC="$(esc "$BIN")"
HERE_ESC="$(esc "$HERE")"
NODE_ESC="$(esc "$NODE_BIN")"
PATH_ESC="$(esc "$PATH")"

sed "s#^Exec=.*#Exec=${BIN_ESC}/fleet-ide open#" "$HERE/packaging/fleet-ide.desktop" > "$APPS/fleet-ide.desktop"

# Render persistent user systemd unit pointed at this checkout and user Node >= 26.
sed \
  -e "s#^WorkingDirectory=.*#WorkingDirectory=${HERE_ESC}#" \
  -e "s#^Environment=PATH=.*#Environment=PATH=${PATH_ESC}#" \
  -e "s#^ExecStart=.*#ExecStart=${NODE_ESC} --max-semi-space-size=2 ${HERE_ESC}/server/src/main.ts#" \
  "$HERE/packaging/fleet-ide.service" > "$UNITS/fleet-ide.service"

if command -v systemctl >/dev/null 2>&1; then
  systemctl --user daemon-reload 2>/dev/null || true
  systemctl --user enable fleet-ide.service 2>/dev/null || true
  if [ "$START_NOW" -eq 1 ]; then
    systemctl --user restart fleet-ide.service 2>/dev/null || true
  fi
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS" 2>/dev/null || true
fi
echo "installed: $BIN/fleet-ide"
echo "installed: $APPS/fleet-ide.desktop"
echo "installed: $UNITS/fleet-ide.service"
