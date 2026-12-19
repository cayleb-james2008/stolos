#!/usr/bin/env bash
# Install the Fleet IDE launcher + desktop entry for this user (no root, no services touched).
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
if ! python3 -c 'import gi' >/dev/null 2>&1; then
  echo "install-local: warning: PyGObject (python3-gi) not found — the native window needs it plus WebKit2GTK 4.1; the browser UI works without them" >&2
fi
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
