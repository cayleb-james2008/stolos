#!/usr/bin/env bash
# Install the Fleet IDE launcher + desktop entry for this user (no root, no services touched).
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
BIN="$HOME/.local/bin"
APPS="$HOME/.local/share/applications"
ICONS="$HOME/.local/share/icons/hicolor/scalable/apps"
mkdir -p "$BIN" "$APPS" "$ICONS"
ln -sfn "$HERE/bin/fleet-ide" "$BIN/fleet-ide"
cp -f "$HERE/packaging/fleet-ide.svg" "$ICONS/fleet-ide.svg"
# rewrite Exec to this checkout (desktop files need an absolute path)
sed "s#^Exec=.*#Exec=$BIN/fleet-ide open#" "$HERE/packaging/fleet-ide.desktop" > "$APPS/fleet-ide.desktop"
echo "installed: $BIN/fleet-ide"
echo "installed: $APPS/fleet-ide.desktop"
