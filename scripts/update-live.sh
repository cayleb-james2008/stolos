#!/usr/bin/env bash
# Update the live Stolos daemon on 127.0.0.1:4780 to current main.
# Pulls main (fast-forward only), rebuilds the web screen, restarts the daemon and checks health.
# Fails loudly if any step fails or the checkout has local changes.
set -euo pipefail

REPO="${STOLOS_DIR:-/home/cayleb/Desktop/Stolos}"
PORT="${FLEET_IDE_PORT:-4780}"
TMPDIR="${TMPDIR:-$HOME/Work/scratch/tmp}"
export TMPDIR
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=4096}"

fail() {
  echo "update-live: ERROR: $*" >&2
  exit 1
}

[ -d "$REPO/.git" ] || fail "repo not found at $REPO"
cd "$REPO"

if [ -n "$(git status --porcelain)" ]; then
  git status --short >&2
  fail "checkout has local changes; refusing to update"
fi

branch="$(git rev-parse --abbrev-ref HEAD)"
[ "$branch" = "main" ] || fail "checkout is on branch '$branch', expected main"

echo "update-live: pulling main (fast-forward only)"
git fetch origin || fail "git fetch failed"
git merge --ff-only origin/main || fail "fast-forward to origin/main failed"

echo "update-live: installing web dependencies"
npm --prefix web ci --no-audit --no-fund || fail "web dependency install failed"

echo "update-live: building web screen"
npm --prefix web run build || fail "web build failed"

echo "update-live: restarting daemon"
"$REPO/bin/fleet-ide" stop || fail "daemon stop failed"
"$REPO/bin/fleet-ide" serve || fail "daemon start failed"

expected="$(node -e 'console.log(JSON.parse(require("fs").readFileSync("package.json","utf8")).version)')" || fail "could not read package.json version"
health="$(curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/api/health")" || fail "health check failed on port ${PORT}"
actual="$(printf '%s' "$health" | node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",()=>console.log(JSON.parse(t).version))')" || fail "could not parse version from health response"
[ "$actual" = "$expected" ] || fail "daemon reports version ${actual}, package.json says ${expected}"

echo "$health"
echo "update-live: daemon on 127.0.0.1:${PORT} is healthy at version ${actual} ($(git rev-parse --short HEAD))"
