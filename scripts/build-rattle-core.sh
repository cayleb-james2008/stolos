#!/usr/bin/env bash
# Build the Stolos core (core/rattle/src/main.rt) with the bundled bootstrapped Rattle compiler.
# Output: core/build/stolos-core, unproved. The TypeScript mirror in server/src/verdict.ts is the fallback.
set -euo pipefail

HERE="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
RATTLE="$HERE/core/rattle-build/rattle"
LIB="$HERE/core/rattle-build/lib"
SRC="$HERE/core/rattle/src/main.rt"
OUT="$HERE/core/build"

if [ ! -x "$RATTLE" ]; then
  echo "build-rattle-core: missing $RATTLE (bundled Rattle compiler)" >&2
  exit 1
fi
if [ ! -f "$SRC" ]; then
  echo "build-rattle-core: missing $SRC" >&2
  exit 1
fi
for c in core os access heap global alloc std; do
  for ext in rti rtc rtg rts; do
    if [ ! -f "$LIB/$c.$ext" ]; then
      echo "build-rattle-core: missing $LIB/$c.$ext" >&2
      exit 1
    fi
  done
done

mkdir -p "$OUT"
"$RATTLE" build --unproved \
  --crate-name stolos_core \
  --output "$OUT/stolos-core" \
  --library-crates core,os,access,heap,global,alloc,std \
  core="$LIB/core.rti" \
  os="$LIB/os.rti,core" \
  access="$LIB/access.rti,core,os" \
  heap="$LIB/heap.rti,core,os,access" \
  global="$LIB/global.rti,core" \
  alloc="$LIB/alloc.rti,core,global" \
  std="$LIB/std.rti,core,os,access,heap,global,alloc" \
  stolos_core="$SRC,core,std"
chmod +x "$OUT/stolos-core"
# A theorem left by an earlier proved build would not describe this binary.
rm -f "$OUT/stolos-core.theorem"
echo "built $OUT/stolos-core (unproved)"
sha256sum "$OUT/stolos-core"
