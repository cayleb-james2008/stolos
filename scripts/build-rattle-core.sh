#!/usr/bin/env bash
# Build the Fleet gate core (core/rattle/src/main.rt) with the bundled bootstrapped Rattle compiler.
# Output: core/build/fleet-gate. The TypeScript mirror in server/src/gate.ts stays the fallback.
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

POLICY_SRC="$HERE/core/rattle/policy/policy.rt"
if [ ! -f "$POLICY_SRC" ]; then
  echo "build-rattle-core: missing $POLICY_SRC" >&2
  exit 1
fi

mkdir -p "$OUT"
"$RATTLE" build --unproved \
  --crate-name fleet_gate \
  --output "$OUT/fleet-gate" \
  --library-crates core,os,access,heap,global,alloc,std \
  core="$LIB/core.rti" \
  os="$LIB/os.rti,core" \
  access="$LIB/access.rti,core,os" \
  heap="$LIB/heap.rti,core,os,access" \
  global="$LIB/global.rti,core" \
  alloc="$LIB/alloc.rti,core,global" \
  std="$LIB/std.rti,core,os,access,heap,global,alloc" \
  fleet_gate="$SRC,core,std"
chmod +x "$OUT/fleet-gate"
echo "built $OUT/fleet-gate (unproved)"
sha256sum "$OUT/fleet-gate"
"$RATTLE" build --unproved \
  --crate-name fleet_policy \
  --output "$OUT/fleet-policy" \
  --library-crates core,os,access,heap,global,alloc,std \
  core="$LIB/core.rti" \
  os="$LIB/os.rti,core" \
  access="$LIB/access.rti,core,os" \
  heap="$LIB/heap.rti,core,os,access" \
  global="$LIB/global.rti,core" \
  alloc="$LIB/alloc.rti,core,global" \
  std="$LIB/std.rti,core,os,access,heap,global,alloc" \
  fleet_policy="$POLICY_SRC,core,std"
chmod +x "$OUT/fleet-policy"
echo "built $OUT/fleet-policy (unproved)"
sha256sum "$OUT/fleet-policy"
