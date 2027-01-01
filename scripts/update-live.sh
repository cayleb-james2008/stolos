#!/usr/bin/env bash
# Update the live Stolos daemon on 127.0.0.1:4780 to current main.
# Refuses while a run is working. Pulls main (fast-forward only), builds the screen, restarts the daemon and checks
# its health. The proved Rattle core (core/build/stolos-core) stays as it is while its source is the same. If anything
# fails after the pull, the previous commit and builds are put back (and restarted if needed).
set -euo pipefail

REPO="${STOLOS_DIR:-$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)}"
PORT="${FLEET_IDE_PORT:-4780}"
URL="http://127.0.0.1:${PORT}"
CORE="core/build/stolos-core"
TMPDIR="${TMPDIR:-$HOME/Work/scratch/tmp}"
export TMPDIR
BUILD_OPTIONS="${NODE_OPTIONS:---max-old-space-size=4096}"
unset NODE_OPTIONS # the daemon must not inherit the build's heap setting

fail() {
  echo "update-live: ERROR: $*" >&2
  exit 1
}

# The proof needs a compiler few computers have, so it is asked for only when the core's own source changed. Where there
# is no proved core, or a changed one cannot be proved, the same rules in TypeScript answer (docs/rattle.md).
keep_or_prove_core() {
  if [ ! -f "$CORE" ]; then
    echo "update-live: no proved core on this computer; the TypeScript rules answer"
  elif git diff --quiet "$old" HEAD -- core/rattle/src; then
    echo "update-live: the core has not changed; the proved one stays"
  elif ! NODE_OPTIONS="$BUILD_OPTIONS" npm run core:prove; then
    rm -f "$CORE"
    echo "update-live: warning: the changed core could not be proved here; the TypeScript rules answer until it is" >&2
  fi
}

# A chat in OpenCode is not in the way: it works on in OpenCode's own server, and its screen here comes back.
refuse_if_busy() {
  curl -fsS --max-time 5 "${URL}/api/health" >/dev/null 2>&1 || return 0
  local state busy
  state="$(curl -fsS --max-time 10 "${URL}/api/state")" || fail "daemon is up but /api/state failed; cannot tell if a run is working"
  busy="$(printf '%s' "$state" | node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",()=>console.log(JSON.parse(t).sessions.filter(s=>!s.inOpenCode&&(s.status==="running"||s.status==="attention")).length))')" ||
    fail "could not read /api/state; cannot tell if a run is working"
  [ "$busy" = "0" ] || fail "${busy} run(s) working or waiting for you; try again when they are done"
}

# Prints why the daemon is not healthy at this checkout's version; silent and 0 when it is.
healthy() {
  local expected health
  expected="$(node -e 'console.log(JSON.parse(require("fs").readFileSync("package.json","utf8")).version)')" || return 1
  health="$(curl -fsS --max-time 10 "${URL}/api/health")" || { echo "update-live: health check failed on port ${PORT}" >&2; return 1; }
  printf '%s' "$health" | node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{const h=JSON.parse(t);
    if(h.ok!==true||h.version!==process.argv[1]||(process.argv[2]&&h.core?.exists===false)){console.error("update-live: unhealthy: "+t);process.exit(1)}})' "$expected" "$([ ! -f "$CORE" ] || echo core)" || return 1
  printf '%s\n' "$health"
}

old=""
backup=""
restarted=0

roll_back() {
  local code=$?
  trap - EXIT
  if [ "$code" -ne 0 ] && [ -n "$old" ]; then
    echo "update-live: going back to ${old:0:12}" >&2
    [ "$restarted" = 0 ] || "$REPO/bin/fleet-ide" stop >&2 || true
    git reset --quiet --keep "$old" || echo "update-live: ERROR: could not return to ${old}" >&2
    local dir
    for dir in web/dist core/build; do
      [ -d "$backup/$dir" ] || continue
      rm -rf "${REPO:?}/$dir"
      cp -a "$backup/$dir" "$REPO/$dir"
    done
    if [ "$restarted" = 1 ]; then
      if "$REPO/bin/fleet-ide" serve >&2 9<&- && healthy >/dev/null; then
        echo "update-live: previous version is running again" >&2
      else
        echo "update-live: ERROR: the previous version did not come back healthy; check 'fleet-ide status'" >&2
      fi
    fi
  fi
  [ -z "$backup" ] || rm -rf "$backup"
  exit "$code"
}

main() {
  [ -d "$REPO/.git" ] || fail "repo not found at $REPO"
  cd "$REPO"
  # Two chats may finish at the same time: the second one waits for the first.
  exec 9<.git
  flock -w 1200 9 || fail "another update is still running"
  if [ -n "$(git status --porcelain)" ]; then
    git status --short >&2
    fail "checkout has local changes; refusing to update"
  fi
  local branch
  branch="$(git rev-parse --abbrev-ref HEAD)"
  [ "$branch" = "main" ] || fail "checkout is on branch '$branch', expected main"
  refuse_if_busy

  mkdir -p "$TMPDIR"
  backup="$(mktemp -d "$TMPDIR/update-live.XXXXXX")"
  mkdir -p "$backup/web" "$backup/core"
  [ ! -d web/dist ] || cp -a web/dist "$backup/web/dist"
  [ ! -d core/build ] || cp -a core/build "$backup/core/build"
  old="$(git rev-parse HEAD)"
  trap roll_back EXIT

  echo "update-live: pulling main (fast-forward only)"
  git fetch origin || fail "git fetch failed"
  git merge --ff-only origin/main || fail "fast-forward to origin/main failed"

  echo "update-live: installing web dependencies"
  NODE_OPTIONS="$BUILD_OPTIONS" npm --prefix web ci --no-audit --no-fund || fail "web dependency install failed"
  echo "update-live: building web screen"
  NODE_OPTIONS="$BUILD_OPTIONS" npm --prefix web run build || fail "web build failed"
  keep_or_prove_core
  local hash="none"
  [ ! -f "$CORE" ] || hash="$(sha256sum "$CORE" | awk '{print $1}')" || fail "could not hash $CORE"

  refuse_if_busy # a run may have started during the build
  echo "update-live: restarting daemon"
  restarted=1
  "$REPO/bin/fleet-ide" stop || fail "daemon stop failed"
  "$REPO/bin/fleet-ide" serve 9<&- || fail "daemon start failed" # the daemon must not keep the lock
  healthy || fail "new version is not healthy"

  trap - EXIT
  rm -rf "$backup"
  if [ -x scripts/install-local.sh ] || [ -f scripts/install-local.sh ]; then
    bash scripts/install-local.sh || echo "update-live: warning: launcher entry not refreshed" >&2
  fi
  echo "update-live: daemon on 127.0.0.1:${PORT} is healthy ($(git rev-parse --short HEAD)); stolos-core sha256=${hash}"
}

# Read completely before running: the pull may replace this file.
main "$@"
