#!/usr/bin/env bash
# Install the Stolos launcher + desktop entry for this user (no root, no services touched).
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
BIN="$HOME/.local/bin"
APPS="$HOME/.local/share/applications"
ICONS="$HOME/.local/share/icons/hicolor/scalable/apps"
for cmd in node curl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "install-local: '$cmd' is required but was not found on PATH" >&2
    exit 1
  fi
done
for cmd in git bwrap pasta; do
  command -v "$cmd" >/dev/null 2>&1 || echo "install-local: warning: '$cmd' not found; agent runs need it" >&2
done
found=""
for cmd in chromium chromium-browser google-chrome-stable google-chrome brave brave-browser microsoft-edge-stable microsoft-edge; do
  if command -v "$cmd" >/dev/null 2>&1; then found="$cmd"; break; fi
done
[ -n "$found" ] || echo "install-local: warning: no Chromium, Chrome, Brave or Edge found; Stolos will open as a tab in your default browser" >&2
mkdir -p "$BIN" "$APPS" "$ICONS"
ln -sfn "$HERE/bin/fleet-ide" "$BIN/fleet-ide"
cp -f "$HERE/packaging/fleet-ide.svg" "$ICONS/fleet-ide.svg"
# rewrite Exec to this checkout (desktop files need an absolute path; escape sed metachars in $BIN)
BIN_ESC="$(printf '%s' "$BIN" | sed 's/[#&\\]/\\&/g')"
sed "s#^Exec=.*#Exec=${BIN_ESC}/fleet-ide open#" "$HERE/packaging/fleet-ide.desktop" > "$APPS/fleet-ide.desktop"
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS" 2>/dev/null || true
fi
echo "installed: $BIN/fleet-ide"
echo "installed: $APPS/fleet-ide.desktop"
