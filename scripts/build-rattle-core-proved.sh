#!/usr/bin/env bash
# Build the Fleet gate core with Rattle's Bazel proof path (NOT --unproved) and install it.
# Needs: Rattle upstream source with a bootstrapped compiler + AnTT binary, and Bazel 9.
#   RATTLE_SRC=~/Work/scratch/rattle-src/rattle   (or set the env var)
#   BAZEL=/path/to/bazel                          (optional; found on PATH or in ~/.cache/bazelisk)
# Output: core/build/fleet-gate (keeps the previous binary as fleet-gate.prev), theorem hash printed.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
RATTLE_SRC="${RATTLE_SRC:-$HOME/Work/scratch/rattle-src/rattle}"
BUILD_DIR="$ROOT/core/rattle-proved-build"
OUT="$ROOT/core/build/fleet-gate"
OUT_POLICY="$ROOT/core/build/fleet-policy"

find_bazel() {
  if [ -n "${BAZEL:-}" ] && [ -x "${BAZEL}" ]; then echo "${BAZEL}"; return 0; fi
  if command -v bazel >/dev/null 2>&1; then command -v bazel; return 0; fi
  local cand
  cand="$(find "$HOME/.cache/bazelisk/downloads" -type f -path '*/bin/bazel' -perm -u+x 2>/dev/null | sort | tail -1)"
  if [ -n "$cand" ]; then echo "$cand"; return 0; fi
  return 1
}

BAZEL_BIN="$(find_bazel || true)"
if [ -z "$BAZEL_BIN" ]; then
  echo "build-rattle-core-proved: bazel was not found (install Bazelisk as bazel, or set BAZEL)" >&2
  exit 1
fi
if [ ! -f "$RATTLE_SRC/MODULE.bazel" ]; then
  echo "build-rattle-core-proved: Rattle source not found at $RATTLE_SRC (set RATTLE_SRC)" >&2
  exit 1
fi
RATTLE_COMPILER="$RATTLE_SRC/build/rattle"
ANTT_BIN="$RATTLE_SRC/build/cargo/release/antt"
if [ ! -x "$RATTLE_COMPILER" ] || [ ! -x "$ANTT_BIN" ]; then
  echo "build-rattle-core-proved: missing bootstrapped compiler ($RATTLE_COMPILER) or antt ($ANTT_BIN)" >&2
  echo "Run Rattle's rattle/bootstrap.sh first (see rattle/README.md)." >&2
  exit 1
fi

BUILD_DIR="$(realpath -m "$BUILD_DIR")"
ROOT_REAL="$(realpath -m "$ROOT")"
case "$BUILD_DIR" in
  "$ROOT_REAL/core/rattle-proved-build") ;;
  *)
    echo "build-rattle-core-proved: unexpected build dir: $BUILD_DIR" >&2
    exit 1
    ;;
esac
if [ -L "$BUILD_DIR" ]; then
  echo "build-rattle-core-proved: build dir is a symlink: $BUILD_DIR" >&2
  exit 1
fi
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/src" "$BUILD_DIR/policy/src" "$BUILD_DIR/antt-override"
cp "$ROOT/core/rattle/src/main.rt" "$BUILD_DIR/src/main.rt"
cp "$ROOT/core/rattle/policy/policy.rt" "$BUILD_DIR/policy/src/main.rt"

cat > "$BUILD_DIR/MODULE.bazel" <<EOF
bazel_dep(name = "rattle")
local_path_override(
    module_name = "rattle",
    path = "$RATTLE_SRC",
)
EOF

cat > "$BUILD_DIR/BUILD.bazel" <<'EOF'
load("@rattle//bazel:rules.bzl", "rattle_binary")

rattle_binary(
    name = "fleet_gate",
    deps = ["@rattle//library/std"],
)
EOF

cat > "$BUILD_DIR/policy/BUILD.bazel" <<'EOF'
load("@rattle//bazel:rules.bzl", "rattle_binary")

rattle_binary(
    name = "fleet_policy",
    deps = ["@rattle//library/std"],
)
EOF

cat > "$BUILD_DIR/antt-override/WORKSPACE" <<'EOF'
workspace(name = "antt_src")
EOF
cat > "$BUILD_DIR/antt-override/BUILD.bazel" <<'EOF'
sh_binary(
    name = "antt",
    srcs = ["antt.sh"],
    visibility = ["//visibility:public"],
)
EOF
cat > "$BUILD_DIR/antt-override/antt.sh" <<EOF
#!/bin/sh
exec "$ANTT_BIN" "\$@"
EOF
chmod +x "$BUILD_DIR/antt-override/antt.sh"

echo "[rattle-proved] bazel: $BAZEL_BIN"
echo "[rattle-proved] rattle src: $RATTLE_SRC"
echo "[rattle-proved] building proved //:fleet_gate //policy:fleet_policy (this checks the logic and stdlib proofs)"
(
  cd "$BUILD_DIR"
  "$BAZEL_BIN" build "--override_repository=rattle+antt_src=$BUILD_DIR/antt-override" //:fleet_gate //policy:fleet_policy
)

TARGET="$BUILD_DIR/bazel-bin/fleet_gate"
THEOREM="$BUILD_DIR/bazel-bin/fleet_gate.theorem"
TARGET_POLICY="$BUILD_DIR/bazel-bin/policy/fleet_policy"
THEOREM_POLICY="$BUILD_DIR/bazel-bin/policy/fleet_policy.theorem"
if [ ! -x "$TARGET" ]; then
  echo "build-rattle-core-proved: bazel did not produce $TARGET" >&2
  exit 1
fi
if [ ! -s "$THEOREM" ]; then
  echo "build-rattle-core-proved: theorem artifact missing or empty ($THEOREM)" >&2
  exit 1
fi
if [ ! -x "$TARGET_POLICY" ]; then
  echo "build-rattle-core-proved: bazel did not produce $TARGET_POLICY" >&2
  exit 1
fi
if [ ! -s "$THEOREM_POLICY" ]; then
  echo "build-rattle-core-proved: theorem artifact missing or empty ($THEOREM_POLICY)" >&2
  exit 1
fi
# Verify the candidates against the TypeScript mirrors BEFORE installing anything.
if command -v node >/dev/null 2>&1; then
  echo "[rattle-proved] checking candidate parity with the TypeScript mirrors"
  (cd "$ROOT" && FLEET_IDE_RATTLE_CORE="$TARGET" FLEET_IDE_RATTLE_POLICY="$TARGET_POLICY" node --test server/test/gate-core.test.ts server/test/policy-core.test.ts)
fi
mkdir -p "$ROOT/core/build"
if [ -f "$OUT" ] && ! cmp -s "$OUT" "$TARGET"; then
  cp -f "$OUT" "$OUT.prev"
  chmod 755 "$OUT.prev" 2>/dev/null || true
fi
cp -f "$TARGET" "$OUT"
chmod 755 "$OUT"
cp -f "$THEOREM" "$ROOT/core/build/fleet-gate.theorem"
chmod 644 "$ROOT/core/build/fleet-gate.theorem"
echo "[rattle-proved] binary sha256: $(sha256sum "$OUT" | awk '{print $1}')"
echo "[rattle-proved] theorem sha256: $(sha256sum "$THEOREM" | awk '{print $1}')"
echo "[rattle-proved] installed $OUT (previous kept at $OUT.prev)"
if [ -f "$OUT_POLICY" ] && ! cmp -s "$OUT_POLICY" "$TARGET_POLICY"; then
  cp -f "$OUT_POLICY" "$OUT_POLICY.prev"
  chmod 755 "$OUT_POLICY.prev" 2>/dev/null || true
fi
cp -f "$TARGET_POLICY" "$OUT_POLICY"
chmod 755 "$OUT_POLICY"
cp -f "$THEOREM_POLICY" "$ROOT/core/build/fleet-policy.theorem"
chmod 644 "$ROOT/core/build/fleet-policy.theorem"
echo "[rattle-proved] policy binary sha256: $(sha256sum "$OUT_POLICY" | awk '{print $1}')"
echo "[rattle-proved] policy theorem sha256: $(sha256sum "$THEOREM_POLICY" | awk '{print $1}')"
echo "[rattle-proved] installed $OUT_POLICY (previous kept at $OUT_POLICY.prev)"
